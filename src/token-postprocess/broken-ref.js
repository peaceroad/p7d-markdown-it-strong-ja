import { ensureLinkCloseMap, ensureWrapperPrefixStats, invalidateDerivedCaches } from './inline-facts.js'
import { bumpPostprocessMetric } from '../token-utils.js'
import {
  isAsteriskEmphasisToken,
  buildBrokenRefWrapperRangeSignals
} from './guards.js'
import {
  BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE,
  BROKEN_REF_FAST_PATH_RESULT_NO_MATCH,
  applyBrokenRefTokenOnlyFastPath
} from './fastpaths.js'

const scanBrokenRefStateWithOpenBracket = (text, out) => {
  let depth = 0
  let lastOpen = -1
  let lastClose = -1
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    if (ch === 0x5B) {
      depth++
      lastOpen = i
    } else if (ch === 0x5D) {
      if (depth > 0) depth--
      lastClose = i
    }
  }
  out.depth = depth
  out.brokenEnd = depth > 0 && lastOpen > lastClose
  out.tailOpen = out.brokenEnd ? lastOpen : -1
  return out
}

const resetBrokenRefScanState = (scanState) => {
  if (!scanState) return scanState
  scanState.depth = 0
  scanState.brokenEnd = false
  scanState.tailOpen = -1
  return scanState
}

const updateBracketDepth = (text, depth) => {
  if (!text || depth <= 0) return depth
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    if (ch === 0x5B) {
      depth++
    } else if (ch === 0x5D) {
      if (--depth === 0) return 0
    }
  }
  return depth
}

const updateBrokenRefWrapperBalance = (token, balance) => {
  if (!isAsteriskEmphasisToken(token)) return
  if (token.type === 'strong_open') balance.strong++
  else if (token.type === 'em_open') balance.em++
  else if (token.type === 'strong_close' && balance.strong > 0) balance.strong--
  else if (token.type === 'em_close' && balance.em > 0) balance.em--
}

const expandSegmentEndForWrapperBalance = (tokens, startIdx, endIdx) => {
  if (!tokens || startIdx < 0 || endIdx < startIdx) return endIdx
  const balance = { strong: 0, em: 0 }
  for (let i = startIdx; i < tokens.length; i++) {
    updateBrokenRefWrapperBalance(tokens[i], balance)
    if (i >= endIdx && balance.strong === 0 && balance.em === 0) return i
  }
  return -1
}

const ensureBrokenRefLinkCloseMap = (tokens, facts = null, hooks = null, fallbackCache = null) => {
  if (hooks && typeof hooks.ensureLinkCloseMap === 'function') {
    return hooks.ensureLinkCloseMap(facts, tokens)
  }
  return ensureLinkCloseMap(fallbackCache, tokens)
}

const ensureBrokenRefWrapperPrefixStats = (tokens, facts = null, hooks = null, fallbackCache = null) => {
  if (hooks && typeof hooks.ensureWrapperPrefixStats === 'function') {
    const prefix = hooks.ensureWrapperPrefixStats(facts, tokens)
    if (Array.isArray(prefix?.strongDepth) && Array.isArray(prefix.emDepth) &&
        prefix.strongDepth.length >= tokens.length && prefix.emDepth.length >= tokens.length) return prefix
  }
  return ensureWrapperPrefixStats(fallbackCache, tokens)
}

const invalidateBrokenRefDerivedCaches = (facts = null, hooks = null, fallbackCache = null) => {
  invalidateDerivedCaches(fallbackCache)
  if (hooks && typeof hooks.invalidateDerivedCaches === 'function') {
    hooks.invalidateDerivedCaches(facts)
  }
}

const markBrokenRefLevelRebuildFrom = (facts = null, startIdx = 0, hooks = null) => {
  if (hooks && typeof hooks.markLevelRebuildFrom === 'function') {
    hooks.markLevelRebuildFrom(facts, startIdx)
  }
}

const BROKEN_REF_FLOW_SKIP_NO_TEXT_MARKER = 'skip-no-text-marker'
const BROKEN_REF_FLOW_SKIP_GUARD = 'skip-guard'
const BROKEN_REF_FLOW_SKIP_NO_ACTIVE_SIGNATURE = 'skip-no-active-signature'
const BROKEN_REF_FLOW_SKIP_NO_FASTPATH_MATCH = 'skip-no-fastpath-match'
const BROKEN_REF_FLOW_REPAIRED = 'repaired'

const resolveBrokenRefSegmentEnd = (children, brokenRefCandidate, closeIdx, metrics = null) => {
  const segmentEnd = expandSegmentEndForWrapperBalance(children, brokenRefCandidate.start, closeIdx)
  if (segmentEnd !== -1) return segmentEnd
  bumpPostprocessMetric(metrics, 'brokenRefFlow', 'wrapper-expand-fallback')
  return closeIdx
}

const resolveBrokenRefCandidateGuardFlow = (
  children,
  brokenRefCandidate,
  segmentEnd,
  metrics = null,
  facts = null,
  hooks = null,
  fallbackCache = null
) => {
  const wrapperSignals = buildBrokenRefWrapperRangeSignals(
    children,
    brokenRefCandidate.start,
    segmentEnd,
    brokenRefCandidate.startTextOffset
  )
  if (!wrapperSignals.hasTextMarker) {
    return BROKEN_REF_FLOW_SKIP_NO_TEXT_MARKER
  }
  if (!wrapperSignals.hasStrong) {
    bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'no-active-signature')
    return BROKEN_REF_FLOW_SKIP_NO_ACTIVE_SIGNATURE
  }
  const { hasOpen, hasNoise, hasImbalance, strongCloseOnly, emCloseOnly } = wrapperSignals
  if (!hasOpen || hasNoise || !hasImbalance) return BROKEN_REF_FLOW_SKIP_GUARD
  // A close with no opener of its kind can belong to an enclosing span.
  const start = brokenRefCandidate.start
  if (start > 0 && (strongCloseOnly || emCloseOnly)) {
    const prefix = ensureBrokenRefWrapperPrefixStats(children, facts, hooks, fallbackCache)
    if ((strongCloseOnly && prefix.strongDepth[start] > 0) ||
        (emCloseOnly && prefix.emDepth[start] > 0)) return BROKEN_REF_FLOW_SKIP_GUARD
  }
  bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'guard-passed')
  return null
}

const resolveBrokenRefFastPathFlow = (
  children,
  brokenRefCandidate,
  segmentEnd,
  linkCloseMap,
  metrics = null
) => {
  const fastPathResult = applyBrokenRefTokenOnlyFastPath(
    children,
    brokenRefCandidate.start,
    segmentEnd,
    linkCloseMap,
    metrics,
    bumpPostprocessMetric
  )
  bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'fastpath-dispatch')
  if (fastPathResult === BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE) {
    bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'no-active-signature')
    return BROKEN_REF_FLOW_SKIP_NO_ACTIVE_SIGNATURE
  }
  if (fastPathResult === BROKEN_REF_FAST_PATH_RESULT_NO_MATCH) {
    bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'no-fastpath-match')
    return BROKEN_REF_FLOW_SKIP_NO_FASTPATH_MATCH
  }
  bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'repaired')
  return BROKEN_REF_FLOW_REPAIRED
}

const observeBrokenRefTextToken = (candidate, text, tokenIdx, scanState) => {
  if (candidate.start === -1) {
    if (!text.includes('[')) return
    const scan = scanBrokenRefStateWithOpenBracket(text, scanState)
    if (scan.brokenEnd) {
      candidate.start = tokenIdx
      candidate.depth = scan.depth
      candidate.startTextOffset = scan.tailOpen
    }
    return
  }
  if (!text.includes('[') && !text.includes(']')) return
  candidate.depth = updateBracketDepth(text, candidate.depth)
  if (candidate.depth === 0) candidate.start = -1
}

// Budgeting and repair must visit the same candidates and use the same
// guard. Count all eligible ranges, or stop at the first successful edit.
const scanBrokenRefCandidates = (children, scanState, facts, hooks, { from, countOnly, metrics }) => {
  resetBrokenRefScanState(scanState)
  const candidate = { start: -1, depth: 0, startTextOffset: 0 }
  const fallbackCache = {}
  let eligible = 0
  for (let j = from; j < children.length; j++) {
    const child = children[j]
    if (!child) continue
    if (child.type === 'text' && child.content) {
      observeBrokenRefTextToken(candidate, child.content, j, scanState)
      continue
    }
    if (child.type !== 'link_open' || candidate.start === -1) continue
    const linkCloseMap = ensureBrokenRefLinkCloseMap(children, facts, hooks, fallbackCache)
    const closeIdx = linkCloseMap.get(j)
    if (closeIdx == null || closeIdx === -1) continue

    bumpPostprocessMetric(metrics, 'brokenRefFlow', 'candidate')
    bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'candidate')
    const end = resolveBrokenRefSegmentEnd(children, candidate, closeIdx, metrics)
    const skip = resolveBrokenRefCandidateGuardFlow(
      children, candidate, end, metrics, facts, hooks, fallbackCache
    )
    if (countOnly) {
      if (!skip) eligible++
    } else {
      const result = skip || resolveBrokenRefFastPathFlow(children, candidate, end, linkCloseMap, metrics)
      bumpPostprocessMetric(metrics, 'brokenRefFlow', result)
      if (result === BROKEN_REF_FLOW_REPAIRED) {
        invalidateBrokenRefDerivedCaches(facts, hooks, fallbackCache)
        markBrokenRefLevelRebuildFrom(facts, candidate.start, hooks)
        return 1
      }
    }
    candidate.start = -1
  }
  return eligible
}

// Neither rewrite edits tokens before the first unresolved bracket. Reuse
// this lower bound across passes, even when the edited range changes length.
const findBrokenRefStart = (children, scanState) => {
  resetBrokenRefScanState(scanState)
  for (let j = 0; j < children.length; j++) {
    const child = children[j]
    if (child?.type !== 'text' || !child.content?.includes('[')) continue
    if (scanBrokenRefStateWithOpenBracket(child.content, scanState).brokenEnd) return j
  }
  return -1
}

const runBrokenRefRepairs = (children, scanState, metrics = null, facts = null, hooks = null) => {
  const result = {
    changed: false,
    hasBracketText: !!facts?.hasBracketText,
    hasEmphasis: !!facts?.hasEmphasis,
    hasLinkClose: !!facts?.hasLinkClose
  }
  const from = findBrokenRefStart(children, scanState)
  if (from === -1) return result

  const pass = { from, metrics }
  let budget = 1
  bumpPostprocessMetric(metrics, 'brokenRefPasses', 'budgeted')
  for (let i = 0; i < budget; i++) {
    bumpPostprocessMetric(metrics, 'brokenRefPasses', 'executed')
    if (!scanBrokenRefCandidates(children, scanState, facts, hooks, pass)) {
      bumpPostprocessMetric(metrics, 'brokenRefPasses', 'stopped-no-repair')
      break
    }
    result.changed = true
    bumpPostprocessMetric(metrics, 'brokenRefPasses', 'repaired')
    if (i === 0) {
      const remaining = scanBrokenRefCandidates(children, scanState, facts, hooks, { from, countOnly: true })
      budget += remaining
      bumpPostprocessMetric(metrics, 'brokenRefPasses', 'budgeted', remaining)
    }
  }

  // Both rewrites keep the bracket text. Complete any missing pre-scan
  // facts once from the final stream, including for direct helper calls.
  result.hasBracketText = true
  for (let i = 0; i < children.length && (!result.hasEmphasis || !result.hasLinkClose); i++) {
    const child = children[i]
    if (child?.type === 'link_close') result.hasLinkClose = true
    if (isAsteriskEmphasisToken(child)) result.hasEmphasis = true
  }
  return result
}

export {
  runBrokenRefRepairs
}
