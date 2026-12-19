import assert from 'assert'
import { pathToFileURL } from 'url'
import MarkdownIt from 'markdown-it'
import mditStrongJa from '../index.js'
import { buildLinkCloseMap } from '../src/token-link-utils.js'

const repairModes = ['japanese', 'japanese-boundary', 'aggressive']
const postprocessRule = 'strong_ja_token_postprocess'

export const runLinkHelperTests = () => {
  let allPass = true
  const runCase = (name, fn) => {
    try {
      fn()
    } catch (err) {
      console.log('Test [link helper, ' + name + '] >>>')
      console.log(err)
      allPass = false
    }
  }

  runCase('link pairs respect nesting and the selected range', () => {
    const tokens = ['link_close', 'link_open', 'text', 'link_open', 'link_close', 'link_close', 'link_open']
      .map(type => ({ type }))
    assert.deepStrictEqual(buildLinkCloseMap(tokens, 0, 6), new Map([[3, 4], [1, 5]]))
    assert.deepStrictEqual(buildLinkCloseMap(tokens, 2, 5), new Map([[3, 4]]))
  })

  runCase('bracketed emphasis leaves independent link labels and their neighbors intact', () => {
    const baseline = new MarkdownIt()
    const sources = [
      '[**注意**] [詳細](u)',
      '[**注意**][詳細](u)',
      '[**注意**] <https://example.org>',
      '*前* [**注意**] [**詳細**](u) *後*',
      '[**注意**] [詳細]',
      '[*注意*]　[詳細]'
    ]
    for (const mode of repairModes) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const source of sources) {
        const input = source + '\n\n[別]: /other' + (source.endsWith('[詳細]') ? '\n[詳細]: /detail' : '')
        assert.strictEqual(md.render(input), baseline.render(input), mode + ' ' + source)
      }
    }
  })

  runCase('unresolved labels retain code delimiters, entities, images and Unicode spaces', () => {
    const baseline = new MarkdownIt()
    const sources = [
      '[**項目** `x`][]\n\n[**項目** x]: /r',
      '[**項目** &amp;][]\n\n[**項目**]: /r',
      '[**項目**![図](img)][]\n\n[**項目**]: /r',
      '[**注**][図　A]\n\n[図 A]: /r',
      '[**注**][図\u00a0A]\n\n[図 A]: /r',
      '![**注**][図　A]\n\n[図 A]: /r'
    ]
    for (const mode of repairModes) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const source of sources) {
        const expected = baseline.render(source)
        assert.doesNotMatch(expected, /<a |src="\/r"/)
        assert.strictEqual(md.render(source), expected, mode + ' ' + source)
      }
    }
  })

  runCase('resolved and unresolved references preserve tokens, maps and reference metadata', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    const input = '前[***寿司***][]と[**注**][図　a]と[**不明**][]後\n\n[***寿司***]: /s "T"\n[図　A]: /fig'
    let original
    md.core.ruler.before(postprocessRule, 'mark_reference_maps', state => {
      const children = state.tokens.find(token => token.type === 'inline').children
      original = children.map((token, i) => {
        token.map = [i, i + 1]
        return { token, content: token.content, meta: token.meta }
      })
    })
    md.core.ruler.after(postprocessRule, 'check_reference_maps', state => {
      const children = state.tokens.find(token => token.type === 'inline').children
      assert.strictEqual(children.length, original.length)
      children.forEach((token, i) => {
        assert.strictEqual(token, original[i].token)
        assert.strictEqual(token.content, original[i].content)
        assert.strictEqual(token.meta, original[i].meta)
        assert.deepStrictEqual(token.map, [i, i + 1])
      })
      const links = children.filter(token => token.type === 'link_open')
      assert.deepStrictEqual(links.map(token => token.meta.label), ['***寿司***', '図　A'])
      assert.strictEqual(links[0].attrGet('title'), 'T')
    })
    assert.strictEqual(md.render(input), new MarkdownIt().render(input))
  })

  runCase('reference links and images share the host expansion budget across paragraphs', () => {
    const first = '[**寿司**][]'
    const second = '[**寿司**][r]'
    const cases = [
      [first, first, '/' + 'x'.repeat(50000), 1],
      ['![図][r]', second, '/img "' + 'x'.repeat(49997) + '"', 1],
      [second, second, '/' + 'x'.repeat(49999), 2]
    ]
    for (const [a, b, target, expected] of cases) {
      const label = a === first ? '**寿司**' : 'r'
      const input = a + '\n\n' + b + '\n\n[' + label + ']: ' + target
      for (const mode of [null, ...repairModes, 'compatible']) {
        const md = new MarkdownIt()
        if (mode) md.use(mditStrongJa, { mode })
        const env = {}
        const tokens = md.parse(input, env).flatMap(token => token.children || [])
        const count = tokens.filter(token => token.type === 'link_open' || token.type === 'image').length
        assert.strictEqual(count, expected, (mode || 'plain') + ' ' + a + ' ' + b)
        assert.strictEqual(env.referenceBudget, expected === 2 ? 0 : 49999)
      }
    }
  })

  if (allPass) {
    console.log('Passed link helper tests.')
  }
  return allPass
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!runLinkHelperTests()) {
    process.exitCode = 1
  }
}
