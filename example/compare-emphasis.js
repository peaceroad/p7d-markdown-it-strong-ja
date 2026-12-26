import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import strongJa from '../index.js'

const guide = readFileSync(new URL('./emphasis-boundaries.md', import.meta.url), 'utf8')
const plain = new MarkdownIt()
const md = new MarkdownIt().use(strongJa)
const blocks = plain.parse(guide, {}).filter(token =>
  token.type === 'fence' && (token.info === 'markdown' || token.info === 'html')
)

assert.ok(blocks.length > 0 && blocks.length % 2 === 0, 'Expected Markdown and HTML pairs')
for (let i = 0; i < blocks.length; i += 2) {
  const input = blocks[i]
  const output = blocks[i + 1]
  assert.equal(input.info, 'markdown')
  assert.equal(output.info, 'html')
  const src = input.content.replace(/\n$/, '')
  const html = md.render(src)
  assert.equal(html, output.content, src)

  const render = options => md.render(src, { __strongJaTokenOpt: options })
  const baseline = plain.render(src)
  assert.equal(render({ mode: 'compatible' }), baseline, src)

  console.log('\n' + JSON.stringify(src))
  console.log('japanese', html.trimEnd())
  for (const [name, other] of [
    ['markdown-it / compatible', baseline],
    ['postprocess: false', render({ postprocess: false })],
    ['japanese-boundary', render({ mode: 'japanese-boundary' })],
    ['aggressive', render({ mode: 'aggressive' })]
  ]) {
    if (other !== html) console.log(name, other.trimEnd())
  }
}
console.log('\nVerified %d examples.', blocks.length / 2)
