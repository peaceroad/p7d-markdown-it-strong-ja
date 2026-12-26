import assert from 'assert'
import path from 'path'
import url from 'url'
import MarkdownIt from 'markdown-it'
import mditStrongJa from '../index.js'
import { parseCaseSections } from './post-processing/case-file-utils.js'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const CASE_FILE = path.join(__dirname, 'post-processing', 'noop-heavy-cases.txt')

const countInlineParseCalls = (markdown, option) => {
  const md = new MarkdownIt().use(mditStrongJa, option)
  const original = md.inline.parse
  let count = 0
  md.inline.parse = function countedInlineParse(src, parserMd, env, outTokens) {
    count++
    return original.call(this, src, parserMd, env, outTokens)
  }
  const html = md.render(markdown)
  md.inline.parse = original
  return { count, html }
}

const runCase = (name, fn, allPassRef) => {
  try {
    fn()
  } catch (err) {
    console.log(`Test [postprocess noop-heavy, ${name}] >>>`)
    console.log(err)
    allPassRef.value = false
  }
}

const checkInlineWrites = (md, prepare, check) => {
  let source
  let writes = 0
  md.core.ruler.before('strong_ja_token_postprocess', 'observe_writes', state => {
    const inline = state.tokens.find(t => t.type === 'inline')
    if (prepare) prepare(inline.children)
    source = new Proxy(inline.children, {
      set (children, key, value) {
        if (typeof key === 'string' && /^\d+$/.test(key)) writes++
        children[key] = value
        return true
      }
    })
    inline.children = source
  })
  md.core.ruler.after('strong_ja_token_postprocess', 'check_writes', state => {
    const children = state.tokens.find(t => t.type === 'inline').children
    assert.strictEqual(children, source)
    check(children, writes)
  })
}

export const runPostprocessNoopHeavyTests = () => {
  const allPassRef = { value: true }
  runCase('postprocess checks inline content before accessing children', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const rule = md.core.ruler.__rules__.find(rule => rule.name === 'strong_ja_token_postprocess')
    const tokens = [{ type: 'inline', content: '通常の日本語です。[リンク](u)', get children () {
      throw new Error('No asterisk in this paragraph')
    } }]
    rule.fn({ md, tokens, env: {} })
  }, allPassRef)

  runCase('an earlier core rule may add markers absent from the original document', () => {
    const md = new MarkdownIt()
    md.core.ruler.push('replace_inline', state => {
      state.tokens[1] = new MarkdownIt().parseInline('é**[東京](u)**é')[0]
    })
    md.use(mditStrongJa, { coreRulesBeforePostprocess: ['replace_inline'] })
    assert.strictEqual(md.render('通常の本文'), '<p>é<strong><a href="u">東京</a></strong>é</p>\n')
  }, allPassRef)

  runCase('balanced links need only the initial token scan', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const cases = [
      '**前** ' + '[項目](u) '.repeat(200),
      '*説明*と**補足** [例][ref] *後* '.repeat(200) + '\n\n[ref]: u',
      '例*前*　*後* **別** '.repeat(200)
    ]
    let reads = 0
    let length = 0
    // Count indexed reads during the rule only, independent of machine speed.
    md.core.ruler.before('strong_ja_token_postprocess', 'count_reads', (state) => {
      const inline = state.tokens.find(token => token.type === 'inline')
      reads = 0
      length = inline.children.length
      inline.children = new Proxy(inline.children, {
        get (children, key) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++
          return children[key]
        }
      })
    })
    md.core.ruler.after('strong_ja_token_postprocess', 'check_reads', () => {
      assert.ok(reads <= length, `${reads} reads for ${length} tokens`)
    })
    const plain = new MarkdownIt()
    for (const input of cases) {
      assert.strictEqual(md.render(input), plain.render(input))
      assert.ok(reads > 0)
    }
  }, allPassRef)

  runCase('only unresolved candidates need the document reference lookup', () => {
    const md = new MarkdownIt().use(mditStrongJa, { mode: 'aggressive' })
    const rule = md.core.ruler.__rules__.find(r => r.name === 'strong_ja_token_postprocess')
    for (const [line, expected] of [
      ['単純な**文章**', 0],
      ['*説明*と**補足** [例][ref]', 0],
      ['**[a**a**[x*](u)*a**', 1]
    ]) {
      const env = { __strongJaTokenOpt: { postprocess: false } }
      const tokens = md.parse((line + '\n\n').repeat(16) + '[ref]: u', env)
      let reads = 0
      rule.fn({ md, tokens, env: { get references () {
        reads++
        return env.references
      } } })
      assert.strictEqual(reads, expected, line)
    }
  }, allPassRef)

  runCase('successive promotions reuse link pairs and preserve the last link', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const count = 160
    let link
    let reads = 0
    md.core.ruler.before('strong_ja_token_postprocess', 'watch_last_link', (state) => {
      link = state.tokens[1].children.findLast(token => token.type === 'link_open')
      link.map = [7, 10]
      link.meta = { label: '東京' }
      // Count inspections of the last link, excluding array moves during splice.
      Object.defineProperty(link, 'type', {
        configurable: true,
        get () {
          reads++
          return 'link_open'
        }
      })
    })
    md.core.ruler.after('strong_ja_token_postprocess', 'check_last_link', (state) => {
      const children = state.tokens[1].children
      const index = children.indexOf(link)
      assert.ok(index > 0)
      assert.ok(reads > 0 && reads <= 32, `${reads} inspections of the last link`)
      assert.deepStrictEqual(link.meta, { label: '東京' })
      assert.deepStrictEqual(children[index - 1].map, [7, 10])
      assert.deepStrictEqual(children[index + 3].map, [7, 10])
    })
    const expected = 'é<strong><a href="u">東京</a></strong> '.repeat(count).trimEnd()
    assert.strictEqual(md.render('é**[東京](u)** '.repeat(count)), `<p>${expected}</p>\n`)
  }, allPassRef)

  runCase('dense link and code promotion writes each array slot at most once', () => {
    for (const code of [false, true]) {
      const target = code ? '`東京`' : '[東京](u)'
      const type = code ? 'code_inline' : 'link_open'
      for (const count of [0, 1, 160, 320, 640]) {
        const md = new MarkdownIt().use(mditStrongJa)
        const prefix = code ? '地名 ' : ''
        const run = ('é**' + target + '** ').repeat(count)
        const suffix = count < 2 ? ('é*' + target + ' ').repeat(160) : ''
        let original
        checkInlineWrites(md, children => {
          original = children.filter(t => t.type === type)
          for (const [i, token] of original.entries()) {
            token.map = [i, i + 1]
            token.meta = { index: i }
          }
        }, (children, writes) => {
          assert.strictEqual(children.filter(t => t.type === 'strong_open').length, count)
          assert.ok(writes <= (count === 0 ? 0 : children.length), type + ': ' + writes + ' writes for ' + children.length)
          let index = 0
          for (const child of children) {
            if (child.type !== type) continue
            assert.strictEqual(child, original[index])
            assert.deepStrictEqual(child.map, [index, index + 1])
            assert.deepStrictEqual(child.meta, { index })
            index++
          }
          assert.strictEqual(index, original.length)
        })
        const content = code ? '<code>東京</code>' : '<a href="u">東京</a>'
        const expected = ('é<strong>' + content + '</strong> ').repeat(count)
        assert.strictEqual(md.render(prefix + run + suffix), '<p>' + prefix + (expected + new MarkdownIt().renderInline(suffix)).trimEnd() + '</p>\n')
      }
    }
  }, allPassRef)

  runCase('nested emphasis edits move each suffix at most once', () => {
    const phrase = 'aa**aa***Text***と*More*bb**bb'
    const fixed = 'aa<strong>aa</strong><em>Text</em><strong>と<em>More</em>bb</strong>bb'
    const second = 'aa**aa<em><strong>Text</strong></em>と<em>More</em>bb**bb'
    for (const [label, expected] of [[phrase, fixed], [phrase + ' ' + phrase, fixed + ' ' + second]]) {
      const md = new MarkdownIt().use(mditStrongJa)
      const count = 80
      checkInlineWrites(md, null, (children, writes) => {
        assert.ok(writes > 0 && writes <= 2 * children.length, writes + ' writes for ' + children.length + ' tokens')
      })
      const input = ('[' + label + '](u) ').repeat(count) + '末尾'
      assert.strictEqual(md.renderInline(input), ('<a href="u">' + expected + '</a> ').repeat(count) + '末尾')
    }
  }, allPassRef)

  runCase('repeated link repairs move the suffix only once and preserve link tokens', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const count = 80
    const pair = '[例 *一 と **強** *二*](u) [例 *一 *`二`*](v) '
    const expected = '<a href="u">例 <em>一 と <strong>強</strong> </em>二*</a> ' +
      '<a href="v">例 <em>一 </em><code>二</code>*</a> '
    let links
    checkInlineWrites(md, children => {
      links = children.filter(t => t.type === 'link_open')
    }, (children, writes) => {
      assert.ok(writes > 0 && writes <= children.length, writes + ' writes for ' + children.length + ' tokens')
      let idx = 0
      for (const child of children) {
        if (child.type === 'link_open') assert.strictEqual(child, links[idx++])
      }
      assert.strictEqual(idx, count * 2)
    })
    assert.strictEqual(md.renderInline(pair.repeat(count) + '末尾'), expected.repeat(count) + '末尾')
  }, allPassRef)

  runCase('a rejected middle candidate leaves shared text and the next opener intact', () => {
    for (const code of [false, true]) {
      const target = code ? '`東京`' : '[東京](u)'
      const body = code ? '<code>東京</code>' : '<a href="u">東京</a>'
      const md = new MarkdownIt().use(mditStrongJa)
      md.core.ruler.before('strong_ja_token_postprocess', 'map_shared_text', state => {
        for (const child of state.tokens[0].children) {
          if (child.type !== 'text' || !child.content.includes(' x')) continue
          child.map = [4, 6]
          child.meta = { source: 'middle' }
        }
      })
      const prefix = code ? '地名 ' : ''
      const input = 'é**' + target + '** x**' + target + '** é**' + target + '**'
      const span = 'é<strong>' + body + '</strong>'
      assert.strictEqual(md.renderInline(prefix + input), prefix + span + ' x**' + body + '** ' + span)
      const middle = md.parseInline(prefix + input)[0].children.find(t => t.content === ' x**')
      assert.deepStrictEqual(middle.map, [4, 6])
      assert.deepStrictEqual(middle.meta, { source: 'middle' })
    }
  }, allPassRef)

  const cases = parseCaseSections(CASE_FILE, {
    defaults: { maxExtra: '', markdown: '' },
    fieldMap: { max_extra: 'maxExtra' },
    multilineFields: ['markdown'],
    transforms: {
      maxExtra: (v) => Number(v || 0)
    },
    isValid: (c) => !!(c.name && Number.isFinite(c.maxExtra) && c.markdown)
  })
  const modeMatrix = [
    { label: 'japanese-boundary', mode: 'japanese-boundary' },
    { label: 'aggressive', mode: 'aggressive' }
  ]

  for (let i = 0; i < cases.length; i++) {
    const testCase = cases[i]
    runCase(testCase.name, () => {
      for (let m = 0; m < modeMatrix.length; m++) {
        const modeCase = modeMatrix[m]
        const on = countInlineParseCalls(testCase.markdown, { mode: modeCase.mode })
        const off = countInlineParseCalls(testCase.markdown, { mode: modeCase.mode, postprocess: false })
        const delta = on.count - off.count
        assert.ok(delta <= testCase.maxExtra, `${modeCase.label} delta=${delta} max=${testCase.maxExtra}`)
        assert.strictEqual(on.html, off.html, `${modeCase.label} html`)
      }
    }, allPassRef)
  }

  return allPassRef.value
}

if (import.meta.url === url.pathToFileURL(process.argv[1]).href) {
  if (runPostprocessNoopHeavyTests()) {
    console.log('Passed postprocess noop-heavy tests.')
  } else {
    process.exitCode = 1
  }
}
