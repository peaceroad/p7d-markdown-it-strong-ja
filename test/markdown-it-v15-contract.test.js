import assert from 'assert'
import { pathToFileURL } from 'url'
import MarkdownIt from 'markdown-it'
import attrs from '@peaceroad/markdown-it-attrs'
import upstreamAttrs from 'markdown-it-attrs'
import mditStrongJa from '../index.js'

const runCase = (name, fn, allPassRef) => {
  try {
    fn()
  } catch (err) {
    console.log(`Test [markdown-it v15 contract, ${name}] >>>`)
    console.log(err)
    allPassRef.value = false
  }
}

const renderPair = (src, options = {}) => {
  const baseline = new MarkdownIt(options)
  const compatible = new MarkdownIt(options).use(mditStrongJa, { mode: 'compatible' })
  return {
    baseline: baseline.render(src),
    compatible: compatible.render(src)
  }
}

export const runMarkdownItV15ContractTests = () => {
  const allPass = { value: true }

  runCase('public runtime APIs used by the plugin remain available', () => {
    const md = new MarkdownIt()
    assert.strictEqual(typeof MarkdownIt.Token, 'function')
    assert.strictEqual(typeof MarkdownIt.StateInline, 'function')
    assert.strictEqual(md.inline.State, MarkdownIt.StateInline)
    assert.strictEqual(typeof md.inline.State.prototype.scanDelims, 'function')
    assert.strictEqual(typeof md.utils.isWhiteSpace, 'function')
  }, allPass)

  runCase('Japanese in-sentence punctuation boundaries still need the plugin', () => {
    const standalone = '**「aaa」**'
    const inSentence = 'これは**「aaa」**です'
    const plain = new MarkdownIt()
    const plugin = new MarkdownIt().use(mditStrongJa)

    assert.strictEqual(plain.render(standalone), '<p><strong>「aaa」</strong></p>\n')
    assert.strictEqual(plugin.render(standalone), plain.render(standalone))
    assert.strictEqual(plain.render(inSentence), '<p>これは**「aaa」**です</p>\n')
    assert.strictEqual(plugin.render(inSentence), '<p>これは<strong>「aaa」</strong>です</p>\n')
  }, allPass)

  runCase('compatible mode keeps v15 image-alt processing', () => {
    const src = '![**alt** `code`][]\n\n[**alt** `code`]: /image.png'
    const rendered = renderPair(src)
    assert.strictEqual(rendered.compatible, rendered.baseline)
    assert.strictEqual(rendered.baseline, '<p><img src="/image.png" alt="alt code"></p>\n')
  }, allPass)

  runCase('compatible mode keeps v15 linkify and entity behavior', () => {
    const src = 'AT&T &copy test@example.com。これは**「aaa」**です'
    const rendered = renderPair(src, { linkify: true })
    assert.strictEqual(rendered.compatible, rendered.baseline)
    assert.match(rendered.baseline, /mailto:test@example\.com/)
    assert.match(rendered.baseline, /AT&amp;T &amp;copy/)
  }, allPass)

  runCase('a shared environment cannot enable the plugin on an unregistered parser', () => {
    const plain = new MarkdownIt()
    const installed = new MarkdownIt().use(mditStrongJa, { mode: 'compatible' })
    const env = { __strongJaTokenOpt: { mode: 'japanese' } }
    const input = 'これは**「例」**です'
    assert.strictEqual(installed.renderInline(input, env), 'これは<strong>「例」</strong>です')
    assert.strictEqual(plain.renderInline(input, env), input)
    assert.strictEqual(new MarkdownIt().renderInline(input, { __strongJaTokenOpt: { mode: 'unknown' } }), input)
  }, allPass)

  runCase('repaired emphasis keeps linkify out of existing links', () => {
    const md = new MarkdownIt({ linkify: true }).use(mditStrongJa)
    const src = '*前***猫*と*犬** [https://example.com と *例*](u)'
    const expected = '<em>前</em><strong>猫<em>と</em>犬</strong> <a href="u">https://example.com と <em>例</em></a>'
    assert.strictEqual(md.renderInline(src), expected)
    const children = md.parseInline(src)[0].children
    const reference = new MarkdownIt().parseInline('*前* **猫*と*犬** [https://example.com と *例*](u)')[0].children
    const levels = tokens => tokens.filter(token => token.nesting).map(token => [token.type, token.level])
    assert.deepStrictEqual(levels(children), levels(reference))
    assert.ok(children.every(token => token.level >= 0))
  }, allPass)

  runCase('unrelated underscore runs survive Japanese repairs', () => {
    const plain = new MarkdownIt()
    for (const mode of ['japanese', 'japanese-boundary', 'aggressive', 'compatible']) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const src of [
        '_*例*中_ と **別** と *文*', '_*例*中_ と **別**',
        '*前 _中_ 後* 2 ** 3', '*前 _中_ 後* 文末**',
        '*前 _中_ 後* 2 ** 3 と *末*', '文 *A _B_ C* 2 ** 3'
      ]) {
        assert.strictEqual(md.renderInline(src), plain.renderInline(src), mode + ' ' + src)
      }
    }
  }, allPass)

  runCase('space-separated inner spans keep their markdown-it direction', () => {
    const plain = new MarkdownIt()
    for (const mode of ['japanese', 'japanese-boundary', 'aggressive']) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      const markers = ['*', '**', '***', '_', '__']
      for (const outer of markers) {
        for (const inner of markers) {
          for (const content of [
            '中', '「重要」', '第一 第二', '𠮷', '中' + inner + ' と ' + inner + '次',
            '[例](u)', '`例`', '文 &amp; 文', '文 ~~内~~ 文',
            '文 *内* 文', '文 **内** 文', '文\n文', '文 `*` 文', '文 [*内*](u) 文', '文 \\* 文'
          ]) {
            const body = outer + '前 ' + inner + content + inner + ' 後' + outer
            for (const src of [body, '[' + body + '](u)']) {
              const expected = plain.renderInline(src)
              for (const postprocess of [false, true]) {
                const env = { __strongJaTokenOpt: { postprocess } }
                assert.strictEqual(md.renderInline(src, env), expected, mode + ' ' + src)
              }
            }
          }
        }
      }
    }
  }, allPass)

  runCase('a nested closer can precede punctuation, text or the next line', () => {
    const plain = new MarkdownIt()
    for (const mode of ['japanese', 'japanese-boundary', 'aggressive']) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const marker of ['*', '**', '***']) {
        for (const gap of ['。', '、', '', '\n', '  \n', '\t']) {
          const src = marker + '前 ' + marker + '中' + marker + gap + '後' + marker
          assert.strictEqual(md.renderInline(src), plain.renderInline(src), mode + ' ' + src)
        }
      }
    }
  }, allPass)

  runCase('a stale opener cannot suppress Japanese quotes in a following sentence', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    assert.strictEqual(md.renderInline('We *fail**. 日本*「例」*です'), 'We <em>fail</em>*. 日本<em>「例」</em>です')
    assert.strictEqual(md.renderInline('例 *項目。本文*「重要」*です。'), '例 *項目。本文<em>「重要」</em>です。')
  }, allPass)

  runCase('code alone does not supply Japanese prose for its own promotion', () => {
    const plain = new MarkdownIt()
    for (const mode of ['japanese', 'japanese-boundary', 'japanese-boundary-guard']) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const src of [
        'é**`東京`**é', 'é**`Tokyo`**é', 'é**`東京`** é**`大阪`**', '`例` é**`Tokyo`**é',
        'é**`東京`**é [例](u)', '[日本](u) é**`Tokyo`**é', 'é**`Tokyo`**é [x](日本)',
        '例 [é**`東京`**é](u)', '[é**`東京`**é](u) 例', '例 [é**`東京`**é][missing]',
        '例 a**`東京`**a', '例 é\\*\\*`東京`\\*\\*é', '**`東京`**'
      ]) assert.strictEqual(md.renderInline(src), plain.renderInline(src), mode + ' ' + src)
    }
    const aggressive = new MarkdownIt().use(mditStrongJa, { mode: 'aggressive' })
    assert.strictEqual(aggressive.renderInline('é**`東京`**é'), 'é<strong><code>東京</code></strong>é')
  }, allPass)

  runCase('unrelated links leave code in Japanese prose eligible in either order', () => {
    const plain = new MarkdownIt()
    for (const mode of ['japanese', 'japanese-boundary', 'japanese-boundary-guard']) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const word of ['東京', 'Tokyo']) {
        const code = 'é**`' + word + '`**é'
        const span = 'é<strong><code>' + word + '</code></strong>é'
        for (const link of ['', '[a](u)', '[例](u)', '[**a**](u)', '**[a](u)**', '[`例`](u)']) {
          const tail = link ? ' ' + link : ''
          const html = plain.renderInline(tail)
          for (const [src, expected] of [
            ['例 ' + code + tail, '例 ' + span + html],
            [link + ' ' + code + ' です', plain.renderInline(link) + ' ' + span + ' です']
          ]) {
            assert.strictEqual(md.renderInline(src), expected, mode + ' ' + src)
            for (const override of [{ postprocess: false }, { mode: 'compatible' }]) {
              assert.strictEqual(md.renderInline(src, { __strongJaTokenOpt: override }), plain.renderInline(src))
            }
          }
        }
        const ref = '例 ' + code + ' [a][ref]\n\n[ref]: /a'
        assert.strictEqual(md.render(ref), '<p>例 ' + span + ' <a href="/a">a</a></p>\n')
        assert.strictEqual(md.parse(ref, {})[1].children.find(t => t.type === 'link_open').meta.label, 'REF')
      }
    }
  }, allPass)

  runCase('mixed link and code promotions keep the surrounding wrappers balanced', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const cities = '地名 é**`東京`** é**[大阪](u)** é**`京都`**'
    assert.strictEqual(md.renderInline(cities),
      '地名 é<strong><code>東京</code></strong> é<strong><a href="u">大阪</a></strong> é<strong><code>京都</code></strong>')
    const src = '~~例 é**`Tokyo`**é~~'
    const html = '<s>例 é<strong><code>Tokyo</code></strong>é</s>'
    assert.strictEqual(md.renderInline(src), html)
    assert.strictEqual(md.renderInline(src + ' [a](u)'), html + ' <a href="u">a</a>')
    for (const input of [cities, src + ' [a](u)']) {
      const stack = []
      for (const token of md.parseInline(input)[0].children) {
        if (token.nesting < 0) assert.strictEqual(stack.pop(), token.tag)
        assert.strictEqual(token.level, stack.length)
        if (token.nesting > 0) stack.push(token.tag)
      }
      assert.strictEqual(stack.length, 0)
    }
  }, allPass)

  runCase('every consecutive code or link candidate can reuse the shared text', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    for (const code of [true, false]) {
      const input = code ? ['地名'] : []
      const output = code ? ['地名'] : []
      for (const city of ['東京', '大阪', '京都', '奈良']) {
        input.push('é**' + (code ? '`' + city + '`' : '[' + city + '](u)') + '**')
        const target = code ? '<code>' + city + '</code>' : '<a href="u">' + city + '</a>'
        output.push('é<strong>' + target + '</strong>')
        assert.strictEqual(md.renderInline(input.join(' ')), output.join(' '))
      }
    }
  }, allPass)

  runCase('disabling either emphasis stage also disables token promotion', () => {
    for (const name of ['both', 'ruler', 'ruler2']) {
      const md = new MarkdownIt().use(mditStrongJa)
      const plain = new MarkdownIt()
      const toggle = (parser, action) => (name === 'both' ? parser : parser.inline[name])[action]('emphasis')
      for (const action of ['enable', 'disable', 'enable']) {
        toggle(md, action)
        toggle(plain, action)
        for (const src of ['**[東京](u)**', '**`例`**', '**本文**']) {
          assert.strictEqual(md.renderInline(src), plain.renderInline(src), name + ' ' + action + ' ' + src)
        }
      }
    }
    const md = new MarkdownIt('zero').enable(['link', 'backticks']).use(mditStrongJa)
    assert.strictEqual(md.renderInline('**[東京](u)**'), '**<a href="u">東京</a>**')
  }, allPass)

  runCase('empty inline input, empty alt and empty table cells follow the host', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const plain = new MarkdownIt()
    assert.strictEqual(md.renderInline(''), '')
    const src = '![](/image)\n\n|項目|値|\n|---|---|\n|**例**| |'
    assert.strictEqual(md.render(src), plain.render(src))
  }, allPass)

  runCase('unregistered attrs and opt-outs leave host whitespace and braces intact', () => {
    const plain = new MarkdownIt()
    for (const options of [{}, { mditAttrs: false }, { mode: 'compatible' }]) {
      const md = new MarkdownIt().use(mditStrongJa, options)
      checkWhitespace(md)
      for (const src of ['本文\n{.x} text }', '本文 {.a}\n**強調**', '1. 項目\n\n{#steps start=8}', '本文\n{{変数}}']) {
        assert.deepStrictEqual(md.parse(src, {}), plain.parse(src, {}))
        assert.deepStrictEqual(md.parseInline(src), plain.parseInline(src))
      }
    }
  }, allPass)

  runAttrsTests(attrs, 'p7d', allPass)
  runAttrsTests(upstreamAttrs, 'upstream', allPass)
  return allPass.value
}

function checkWhitespace (md) {
  for (const [src, output] of [['foo ', 'foo '], ['foo\t', 'foo\t'], ['本文&#32;', '本文 '], ['本文&#9;', '本文\t']]) {
    assert.strictEqual(md.renderInline(src), output)
    assert.strictEqual(md.parseInline(src)[0].children.at(-1).content, output)
    if (src.includes('&#')) assert.strictEqual(md.render(src), '<p>' + output + '</p>\n')
  }
}

function runAttrsTests (mditAttrs, label, allPass) {
  const withAttrs = (attrsFirst, pluginOptions = {}, attrsOptions = {}) => {
    const md = new MarkdownIt()
    const opts = { errorHandler (error) { throw error }, ...attrsOptions }
    if (attrsFirst) md.use(mditAttrs, opts)
    md.use(mditStrongJa, pluginOptions)
    if (!attrsFirst) md.use(mditAttrs, opts)
    return md
  }

  runCase(label + ' preserves list and paragraph attributes in either order', () => {
    const reference = new MarkdownIt().use(mditAttrs, { errorHandler (error) { throw error } })
    const continued = '- e {.li-style}\n*{.ul-style}*'
    const steps = '1. 項目\n\n{#steps start=8}'
    for (const attrsFirst of [true, false]) {
      const md = withAttrs(attrsFirst)
      assert.strictEqual(md.render(steps), '<ol id="steps" start="8">\n<li>項目</li>\n</ol>\n')
      assert.strictEqual(md.render('- **項目**&amp;{.item}\n{.list}'),
        '<ul class="list">\n<li class="item"><strong>項目</strong>&amp;</li>\n</ul>\n')
      assert.strictEqual(md.render('> **引用**\\*{.para}\n> {.quote}'),
        '<blockquote class="quote">\n<p class="para"><strong>引用</strong>*</p>\n</blockquote>\n')
      for (const src of [continued, '- 子\n{#id .list}', '> 本文\n> {#quote}', '本文\n{#a .b}',
        '- 子\n{title="a}b"}', '本文\n{title="C# (50%)"}', '本文\n{title="a@b"}']) {
        assert.strictEqual(md.render(src), reference.render(src), src)
      }
      const doubled = withAttrs(attrsFirst, {}, { leftDelimiter: '{{', rightDelimiter: '}}' })
      assert.strictEqual(doubled.render('1. 項目\n\n{{#steps start=8}}'), md.render(steps))
      const template = '本文\n{{変数}}'
      assert.strictEqual(md.render(template), reference.render(template))
      if (mditAttrs === attrs) assert.strictEqual(md.render(template), '<p>本文\n{{変数}}</p>\n')
      const filtered = withAttrs(attrsFirst, {}, { allowedAttributes: ['id'] })
      assert.strictEqual(filtered.render(steps), '<ol id="steps">\n<li>項目</li>\n</ol>\n')
    }
  }, allPass)

  runCase(label + ' preserves whitespace and delegates filters and custom delimiters', () => {
    for (const attrsFirst of [true, false]) {
      const md = withAttrs(attrsFirst)
      assert.strictEqual(md.render('Text&#32;  {.class}'), '<p class="class">Text  </p>\n')
      checkWhitespace(md)
      for (const src of ['Text  {.class}', 'a**b**c  {.style}', 'これは**テスト**です  {.style}']) {
        const expected = new MarkdownIt().use(mditAttrs).render(src)
        assert.ok(expected.endsWith(' </p>\n'))
        assert.strictEqual(md.render(src), expected)
      }
      const options = { leftDelimiter: '{%', rightDelimiter: '%}' }
      const custom = withAttrs(attrsFirst, {}, options)
      const input = '1. 項目\n\n{%#steps title=a}b%}'
      const reference = new MarkdownIt().use(mditAttrs, options)
      assert.strictEqual(custom.render(input), '<ol id="steps" title="a}b">\n<li>項目</li>\n</ol>\n')
      assert.deepStrictEqual(custom.parse(input, {}), reference.parse(input, {}))
      const filtered = withAttrs(attrsFirst, {}, { allowedAttributeValues: ['8'] })
      assert.strictEqual(filtered.render('1. 項目\n\n{#steps start=8}'), '<ol start="8">\n<li>項目</li>\n</ol>\n')
    }
  }, allPass)

  runCase(label + ' keeps block parsing and token ownership with attrs', () => {
    const reference = new MarkdownIt().use(mditAttrs, { errorHandler (error) { throw error } }).disable('text_join')
    const plain = new MarkdownIt().disable('text_join')
    const stray = '本文\n{.x} text }'
    const expected = mditAttrs === attrs ? '<p>本文\n{.x} text }</p>\n' : '<p class="x">本文</p>\n'
    assert.strictEqual(reference.render(stray), expected)
    for (const attrsFirst of [true, false]) {
      for (const options of [{}, { mditAttrs: false }, { mode: 'compatible' }]) {
        const md = withAttrs(attrsFirst, options).disable('text_join')
        for (const src of [stray, '本文\n{.label} u }\n\n- 説明\n{.list} tail }', '本文 {.a}\n**強調**',
          '本文\n{{変数}}', '本文\n{title="a}b"}', '1. 項目\n\n{#steps start=8}']) {
          assert.strictEqual(md.render(src), reference.render(src), src)
          assert.deepStrictEqual(md.parse(src, {}), reference.parse(src, {}), src)
        }
        md.disable('curly_attributes')
        assert.deepStrictEqual(md.parse(stray, {}), plain.parse(stray, {}))
        assert.deepStrictEqual(md.parseInline('本文\n{.note}'), plain.parseInline('本文\n{.note}'))
        md.enable('text_join')
        checkWhitespace(md)
      }
    }
  }, allPass)

  runCase('attrs accepts inline emphasis in either order and leaves trailing block attrs literal in renderInline', () => {
    for (const attrsFirst of [false, true]) {
      const md = withAttrs(attrsFirst)
      assert.strictEqual(md.renderInline('**例**{.note}'), '<strong class="note">例</strong>')
      assert.strictEqual(md.renderInline('文{.note}'), '文{.note}')
      assert.strictEqual(md.render('文{.note}'), '<p class="note">文</p>\n')
      const src = 'これは**「例」**{.note}です'
      const html = 'これは<strong class="note">「例」</strong>です'
      assert.strictEqual(md.renderInline(src), html)
      assert.strictEqual(md.render(src), '<p>' + html + '</p>\n')
    }
  }, allPass)

  runCase('a final softbreak and block attributes have no target in inline mode', () => {
    for (const attrsFirst of [true, false]) {
      const md = withAttrs(attrsFirst)

      for (const suffix of ['{#id}', '{.note}', '{lang=ja}', '{#id .note}']) {
        const src = '本文\n' + suffix
        assert.strictEqual(md.renderInline(src), src)
        const [inline] = md.parseInline(src)
        assert.deepStrictEqual(inline.children.map(t => t.type), ['text', 'softbreak', 'text'])
        assert.strictEqual(inline.children[2].content, suffix)
        assert.strictEqual(inline.attrs, null)
      }
      assert.strictEqual(md.render('本文\n{.note}'), '<p class="note">本文</p>\n')
      assert.strictEqual(md.renderInline('**「例」**{.ok}\n{.note}'), '<strong class="ok">「例」</strong>\n{.note}')
      assert.strictEqual(md.renderInline('本文  \n{.note}'), '本文<br>\n{.note}')
      assert.strictEqual(md.renderInline('本文\n`code`{.note}'), '本文\n<code class="note">code</code>')
      assert.strictEqual(md.renderInline('本文\n[リンク](u){.note}'), '本文\n<a href="u" class="note">リンク</a>')

      md.disable('text_join')
      assert.deepStrictEqual(md.parseInline('本文\n{#id}')[0].children.map(t => t.type), ['text', 'softbreak', 'text'])
    }
  }, allPass)

  runCase('the inline guard respects attrs options and propagates filter errors', () => {
    for (const attrsFirst of [true, false]) {
      const md = withAttrs(attrsFirst, { coreRulesBeforePostprocess: ['curly_attributes'] }, {
        leftDelimiter: '[[',
        rightDelimiter: ']]',
        allowedAttributes: ['id']
      })
      assert.strictEqual(
        md.renderInline('**例**[[.skip #keep]]\n[[.note]]'),
        '<strong id="keep">例</strong>\n[[.note]]'
      )
      const failure = new Error('attribute filter failed')
      const filter = /^class$/
      filter.test = () => { throw failure }
      const strict = withAttrs(attrsFirst, {}, { allowedAttributes: [filter] })
      assert.throws(() => strict.renderInline('**例**{.a}\n{.note}'), error => error === failure)
    }
  }, allPass)

  runCase(label + ' preserves the original inline handler on opt-out only', () => {
    const input = '本文\n{.note}'
    const run = (attrsFirst, options, override) => {
      const errors = []
      const opts = { errorHandler (error, pattern) { errors.push([error.name, pattern]) } }
      const md = options ? withAttrs(attrsFirst, options, opts) : new MarkdownIt().use(mditAttrs, opts)
      const env = { __strongJaTokenOpt: override }
      const html = md.renderInline(input, env)
      const tokens = md.parseInline(input, env)
      return { html, tokens, errors }
    }
    const baseline = run()
    assert.deepStrictEqual(baseline.errors.map(([name]) => name), mditAttrs === attrs ? [] : ['TypeError', 'TypeError'])
    for (const first of [true, false]) {
      assert.deepStrictEqual(run(first, { mditAttrs: false }), baseline)
      assert.deepStrictEqual(run(first, {}, { mode: 'compatible' }), baseline)
      assert.deepStrictEqual(run(first, { mode: 'compatible' }, { mode: 'japanese' }), { ...baseline, errors: [] })
    }
  }, allPass)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (runMarkdownItV15ContractTests()) {
    console.log('Passed markdown-it v15 contract tests.')
  } else {
    process.exitCode = 1
  }
}
