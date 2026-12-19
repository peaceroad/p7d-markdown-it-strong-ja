import assert from 'assert'
import { pathToFileURL } from 'url'
import MarkdownIt from 'markdown-it'
import mditAttrs from 'markdown-it-attrs'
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

const withAttrs = (attrsFirst, pluginOptions = {}, attrsOptions = {}) => {
  const md = new MarkdownIt()
  const opts = { errorHandler (error) { throw error }, ...attrsOptions }
  if (attrsFirst) md.use(mditAttrs, opts)
  md.use(mditStrongJa, pluginOptions)
  if (!attrsFirst) md.use(mditAttrs, opts)
  return md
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

  runCase('empty inline input, empty alt and empty table cells follow the host', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const plain = new MarkdownIt()
    assert.strictEqual(md.renderInline(''), '')
    const src = '![](/image)\n\n|項目|値|\n|---|---|\n|**例**| |'
    assert.strictEqual(md.render(src), plain.render(src))
  }, allPass)

  runCase('attrs accepts inline emphasis in either order and leaves trailing block attrs literal in renderInline', () => {
    for (const attrsFirst of [false, true]) {
      const md = withAttrs(attrsFirst)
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

  runCase('compatible mode and disabled integration preserve the upstream handler', () => {
    const input = '本文\n{.note}'
    const render = (options, override) => {
      const errors = []
      const opts = { errorHandler (error, pattern) { errors.push([error.name, pattern]) } }
      const md = options ? withAttrs(true, options, opts) : new MarkdownIt().use(mditAttrs, opts)
      const html = md.renderInline(input, { __strongJaTokenOpt: override })
      return { html, errors }
    }
    const baseline = render()
    assert.deepStrictEqual(render({ mditAttrs: false }), baseline)
    assert.deepStrictEqual(render({}, { mode: 'compatible' }), baseline)
    assert.deepStrictEqual(render({ mode: 'compatible' }, { mode: 'japanese' }), { html: input, errors: [] })
  }, allPass)

  return allPass.value
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (runMarkdownItV15ContractTests()) {
    console.log('Passed markdown-it v15 contract tests.')
  } else {
    process.exitCode = 1
  }
}
