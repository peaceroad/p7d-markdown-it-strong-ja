import assert from 'assert'
import path from 'path'
import url from 'url'
import MarkdownIt from 'markdown-it'
import mditStrongJa from '../index.js'
import {
  applyBrokenRefTokenOnlyFastPath,
  BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE,
  BROKEN_REF_FAST_PATH_RESULT_NO_MATCH
} from '../src/token-postprocess/fastpaths.js'
import { parseCaseSections } from './post-processing/case-file-utils.js'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const CASE_FILE = path.join(__dirname, 'post-processing', 'fastpath-cases.txt')

const renderWithMetrics = (markdown, option = { mode: 'aggressive' }) => {
  const md = new MarkdownIt().use(mditStrongJa, { ...(option || {}) })
  const env = { __strongJaPostprocessMetrics: {} }
  md.render(markdown, env)
  return env.__strongJaPostprocessMetrics || {}
}

const assertPathHit = (metrics, bucket, key, label) => {
  const table = metrics && metrics[bucket] ? metrics[bucket] : null
  const count = table && typeof table[key] === 'number' ? table[key] : 0
  assert.ok(count > 0, `${label}: expected ${bucket}.${key} hit`)
}

export const runPostprocessFastPathTests = () => {
  let allPass = true
  const runCase = (name, fn) => {
    try {
      fn()
    } catch (err) {
      console.log(`Test [postprocess fastpath, ${name}] >>>`)
      console.log(err)
      allPass = false
    }
  }

  runCase('matching and rewriting share the validated link position', () => {
    const text = content => ({ type: 'text', content })
    const tokens = [
      text('['), { type: 'strong_close' }, text('['), { type: 'strong_open' },
      text('強調'), { type: 'strong_close' }, text(''), text(''),
      { type: 'link_open' }, text('東京'), { type: 'link_close' }
    ]
    let lookups = 0
    const pairs = { get (i) {
      lookups++
      assert.strictEqual(i, 8)
      return 10
    } }
    const apply = () => applyBrokenRefTokenOnlyFastPath(tokens, 0, 10, pairs)
    tokens[5].markup = '__'
    assert.strictEqual(apply(), BROKEN_REF_FAST_PATH_RESULT_NO_MATCH)
    tokens[5].markup = '**'
    tokens[9].type = 'em_open'
    assert.strictEqual(apply(), BROKEN_REF_FAST_PATH_RESULT_NO_MATCH)
    tokens[9].type = 'text'
    tokens[8].type = 'code_inline'
    assert.strictEqual(apply(), BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE)
    tokens[8].type = 'link_open'
    const link = tokens[8]
    assert.strictEqual(apply(), 1)
    assert.strictEqual(lookups, 3)
    assert.strictEqual(tokens[5], link)
  })

  const cases = parseCaseSections(CASE_FILE, {
    defaults: { mode: '', bucket: '', key: '', markdown: '' },
    multilineFields: ['markdown'],
    isValid: (c) => !!(c.name && c.mode && c.bucket && c.key && c.markdown)
  })

  for (let i = 0; i < cases.length; i++) {
    const testCase = cases[i]
    runCase(testCase.name, () => {
      const metrics = renderWithMetrics(testCase.markdown, { mode: testCase.mode })
      assertPathHit(metrics, testCase.bucket, testCase.key, testCase.name)
    })
  }

  if (allPass) {
    console.log('Passed postprocess fast-path tests.')
  }
  return allPass
}

if (import.meta.url === url.pathToFileURL(process.argv[1]).href) {
  if (!runPostprocessFastPathTests()) {
    process.exitCode = 1
  }
}
