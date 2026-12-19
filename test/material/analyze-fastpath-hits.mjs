import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import mditStrongJa from '../../index.js'
import { makeRng, genCase } from './postprocess-corpus.mjs'

const addCounts = (dst, src) => {
  if (!src || typeof src !== 'object') return
  for (const [k, v] of Object.entries(src)) {
    dst[k] = (dst[k] || 0) + v
  }
}

const parseArgs = () => {
  const out = {
    seed: 20260214,
    count: 4000,
    mode: 'aggressive'
  }
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i]
    if (arg === '--seed' && i + 1 < process.argv.length) {
      out.seed = Number(process.argv[++i])
      continue
    }
    if (arg === '--count' && i + 1 < process.argv.length) {
      out.count = Number(process.argv[++i])
      continue
    }
    if (arg === '--mode' && i + 1 < process.argv.length) {
      out.mode = String(process.argv[++i] || out.mode)
    }
  }
  return out
}

const shorten = (text, max = 180) => {
  const oneLine = text.replace(/\n/g, '\\n')
  if (oneLine.length <= max) return oneLine
  return oneLine.slice(0, max - 1) + '…'
}

// Check final tokens before the renderer can hide incorrect nesting levels.
const checkInlineStructure = (state) => {
  for (const block of state.tokens) {
    if (block.type !== 'inline') continue
    const stack = []
    for (const token of block.children) {
      if (token.nesting < 0) assert.equal(stack.pop(), token.tag, state.src)
      assert.equal(token.level, stack.length, state.src)
      if (token.nesting > 0) {
        if (token.type === 'link_open') assert.ok(!stack.includes('a'), state.src)
        stack.push(token.tag)
      }
    }
    assert.equal(stack.length, 0, state.src)
  }
}

const run = ({ seed = 20260214, count = 4000, mode = 'aggressive' } = {}) => {
  const rng = makeRng(seed)
  const md = new MarkdownIt().use(mditStrongJa, { mode })
  md.core.ruler.push('check_inline_structure', checkInlineStructure)
  const totals = {
    brokenRefFastPaths: Object.create(null),
    tailFastPaths: Object.create(null),
    brokenRefFlow: Object.create(null),
    brokenRefCandidateFlow: Object.create(null),
    brokenRefPasses: Object.create(null),
    emphasisFixers: Object.create(null),
    emphasisSanitize: Object.create(null)
  }
  const examples = {
    brokenRefFastPaths: Object.create(null),
    tailFastPaths: Object.create(null),
    brokenRefCandidateFlow: Object.create(null),
    emphasisFixers: Object.create(null),
    emphasisSanitize: Object.create(null)
  }

  for (let i = 0; i < count; i++) {
    const src = genCase(rng)
    const env = { __strongJaPostprocessMetrics: {} }
    md.render(src, env)
    const metrics = env.__strongJaPostprocessMetrics || {}
    addCounts(totals.brokenRefFastPaths, metrics.brokenRefFastPaths)
    addCounts(totals.tailFastPaths, metrics.tailFastPaths)
    addCounts(totals.brokenRefFlow, metrics.brokenRefFlow)
    addCounts(totals.brokenRefCandidateFlow, metrics.brokenRefCandidateFlow)
    addCounts(totals.brokenRefPasses, metrics.brokenRefPasses)
    addCounts(totals.emphasisFixers, metrics.emphasisFixers)
    addCounts(totals.emphasisSanitize, metrics.emphasisSanitize)
    if (metrics.brokenRefFastPaths) {
      for (const key of Object.keys(metrics.brokenRefFastPaths)) {
        if (!examples.brokenRefFastPaths[key]) examples.brokenRefFastPaths[key] = src
      }
    }
    if (metrics.tailFastPaths) {
      for (const key of Object.keys(metrics.tailFastPaths)) {
        if (!examples.tailFastPaths[key]) examples.tailFastPaths[key] = src
      }
    }
    if (metrics.emphasisFixers) {
      for (const key of Object.keys(metrics.emphasisFixers)) {
        if (!examples.emphasisFixers[key]) examples.emphasisFixers[key] = src
      }
    }
    if (metrics.brokenRefCandidateFlow) {
      for (const key of Object.keys(metrics.brokenRefCandidateFlow)) {
        if (!examples.brokenRefCandidateFlow[key]) examples.brokenRefCandidateFlow[key] = src
      }
    }
    if (metrics.emphasisSanitize) {
      for (const key of Object.keys(metrics.emphasisSanitize)) {
        if (!examples.emphasisSanitize[key]) examples.emphasisSanitize[key] = src
      }
    }
  }

  console.log(`[fastpath-analyze] seed=${seed} count=${count} mode=${mode}`)
  console.log('[fastpath-analyze] brokenRefFastPaths:', totals.brokenRefFastPaths)
  console.log('[fastpath-analyze] tailFastPaths:', totals.tailFastPaths)
  console.log('[fastpath-analyze] brokenRefFlow:', totals.brokenRefFlow)
  console.log('[fastpath-analyze] brokenRefCandidateFlow:', totals.brokenRefCandidateFlow)
  console.log('[fastpath-analyze] brokenRefPasses:', totals.brokenRefPasses)
  console.log('[fastpath-analyze] emphasisFixers:', totals.emphasisFixers)
  console.log('[fastpath-analyze] emphasisSanitize:', totals.emphasisSanitize)

  const dumpExamples = (bucketName) => {
    const bucket = examples[bucketName]
    const keys = Object.keys(bucket)
    if (keys.length === 0) return
    console.log(`[fastpath-analyze] examples:${bucketName}`)
    for (const key of keys) {
      console.log(`  - ${key}: ${shorten(bucket[key])}`)
    }
  }

  dumpExamples('brokenRefFastPaths')
  dumpExamples('tailFastPaths')
  dumpExamples('brokenRefCandidateFlow')
  dumpExamples('emphasisFixers')
  dumpExamples('emphasisSanitize')
}

run(parseArgs())
