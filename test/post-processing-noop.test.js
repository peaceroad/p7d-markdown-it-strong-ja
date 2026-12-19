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

  runCase('balanced links do not rescan the remaining paragraph', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const input = '**前** ' + '[項目](u) '.repeat(200)
    let reads = 0
    let length = 0
    // Count indexed reads during the rule only, independent of machine speed.
    md.core.ruler.before('strong_ja_token_postprocess', 'count_reads', (state) => {
      const inline = state.tokens.find(token => token.type === 'inline')
      length = inline.children.length
      inline.children = new Proxy(inline.children, {
        get (children, key) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++
          return children[key]
        }
      })
    })
    md.core.ruler.after('strong_ja_token_postprocess', 'check_reads', () => {
      assert.ok(reads <= 6 * length, `${reads} reads for ${length} tokens`)
    })
    assert.strictEqual(md.render(input), new MarkdownIt().render(input))
    assert.ok(reads > 0)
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
