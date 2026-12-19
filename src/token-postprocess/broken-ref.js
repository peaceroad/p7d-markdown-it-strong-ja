import { ensureLinkCloseMap, ensureWrapperPrefixStats, invalidateDerivedCaches } from './inline-facts.js'
import { bumpPostprocessMetric } from '../token-utils.js'
import {
  isAsteriskEmphasisToken,
  buildBrokenRefWrapperRangeSignals,
  shouldAttemptBrokenRefRewrite
} from './guards.js'
import {
  BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE,
  BROKEN_REF_FAST_PATH_RESULT_NO_MATCH,
  applyBrokenRefTokenOnlyFastPath
} from './fastpaths.js'

const scanBrokenRefStateWithOpenBracket = (text, out) => {
  if (!text) {
    out.depth = 0
    out.brokenEnd = false
    out.tailOpen = -1
    return out
  }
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
      if (depth > 0) {
        depth--
        if (depth === 0) return 0
      }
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
    return hooks.ensureWrapperPrefixStats(facts, tokens)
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

const needsBrokenRefWrapperPrefixStats = (startIdx, wrapperSignals) => {
  if (startIdx <= 0 || !wrapperSignals) return false
  return (wrapperSignals.strongCloseInRange > 0 && wrapperSignals.strongOpenInRange === 0) ||
    (wrapperSignals.emCloseInRange > 0 && wrapperSignals.emOpenInRange === 0)
}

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
  if (!hasBrokenRefActiveFastPathTokenSignal(wrapperSignals)) {
    bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'no-active-signature')
    return BROKEN_REF_FLOW_SKIP_NO_ACTIVE_SIGNATURE
  }
  const needsWrapperPrefixStats = needsBrokenRefWrapperPrefixStats(
    brokenRefCandidate.start,
    wrapperSignals
  )
  const wrapperPrefixStats = needsWrapperPrefixStats
    ? ensureBrokenRefWrapperPrefixStats(children, facts, hooks, fallbackCache)
    : null
  if (!shouldAttemptBrokenRefRewrite(
    children,
    brokenRefCandidate.start,
    segmentEnd,
    brokenRefCandidate.startTextOffset,
    wrapperPrefixStats,
    wrapperSignals
  )) {
    return BROKEN_REF_FLOW_SKIP_GUARD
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

const runBrokenRefCandidateRewrite = (
  children,
  brokenRefCandidate,
  closeIdx,
  linkCloseMap,
  metrics = null,
  facts = null,
  hooks = null,
  fallbackCache = null
) => {
  const segmentEnd = resolveBrokenRefSegmentEnd(children, brokenRefCandidate, closeIdx, metrics)
  const guardFlow = resolveBrokenRefCandidateGuardFlow(
    children,
    brokenRefCandidate,
    segmentEnd,
    metrics,
    facts,
    hooks,
    fallbackCache
  )
  if (guardFlow) return guardFlow
  const fastPathFlow = resolveBrokenRefFastPathFlow(
    children,
    brokenRefCandidate,
    segmentEnd,
    linkCloseMap,
    metrics
  )
  if (fastPathFlow !== BROKEN_REF_FLOW_REPAIRED) return fastPathFlow
  invalidateBrokenRefDerivedCaches(facts, hooks, fallbackCache)
  markBrokenRefLevelRebuildFrom(facts, brokenRefCandidate.start, hooks)
  return BROKEN_REF_FLOW_REPAIRED
}

const resetBrokenRefCandidateState = (candidateState) => {
  candidateState.start = -1
  candidateState.depth = 0
  candidateState.startTextOffset = 0
  return candidateState
}

const startBrokenRefCandidateState = (candidateState, tokenIdx, scan) => {
  candidateState.start = tokenIdx
  candidateState.depth = scan.depth
  candidateState.startTextOffset = scan.tailOpen > 0 ? scan.tailOpen : 0
  return candidateState
}

const createBrokenRefPassSignals = (seedSignals = null) => {
  const seed = seedSignals || {}
  return {
    hasBracketText: !!seed.hasBracketText,
    hasEmphasis: !!seed.hasEmphasis,
    hasLinkClose: !!seed.hasLinkClose
  }
}

const observeBrokenRefTextToken = (passSignals, candidateState, text, tokenIdx, scanState) => {
  const hasOpenBracket = text.indexOf('[') !== -1
  const hasCloseBracket = text.indexOf(']') !== -1
  if (passSignals && !passSignals.hasBracketText && (hasOpenBracket || hasCloseBracket)) {
    passSignals.hasBracketText = true
  }
  if (candidateState.start === -1) {
    if (!hasOpenBracket) return
    const scan = scanBrokenRefStateWithOpenBracket(text, scanState)
    if (scan.brokenEnd) {
      startBrokenRefCandidateState(candidateState, tokenIdx, scan)
    }
    return
  }
  if (!hasOpenBracket && !hasCloseBracket) return
  candidateState.depth = updateBracketDepth(text, candidateState.depth)
  if (candidateState.depth <= 0) {
    resetBrokenRefCandidateState(candidateState)
  }
}

const observeBrokenRefPassTokenFlags = (passSignals, child) => {
  if (!passSignals.hasEmphasis && isAsteriskEmphasisToken(child)) {
    passSignals.hasEmphasis = true
  }
  if (!passSignals.hasLinkClose && child.type === 'link_close') {
    passSignals.hasLinkClose = true
  }
}

const buildBrokenRefRepairPassResult = (didRepair, passSignals) => {
  return {
    didRepair,
    hasBracketText: passSignals.hasBracketText,
    hasEmphasis: passSignals.hasEmphasis,
    hasLinkClose: passSignals.hasLinkClose
  }
}

const collectBrokenRefPassSignals = (children, seedSignals = null) => {
  const passSignals = createBrokenRefPassSignals(seedSignals)
  if (!children || children.length === 0) return passSignals
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (!child) continue
    if (!passSignals.hasBracketText && child.type === 'text' && child.content) {
      if (child.content.indexOf('[') !== -1 || child.content.indexOf(']') !== -1) {
        passSignals.hasBracketText = true
      }
    }
    observeBrokenRefPassTokenFlags(passSignals, child)
    if (passSignals.hasBracketText && passSignals.hasEmphasis && passSignals.hasLinkClose) {
      break
    }
  }
  return passSignals
}

const tryRepairBrokenRefCandidateAtLinkOpen = (
  children,
  child,
  childIdx,
  brokenRefCandidate,
  passSignals,
  metrics = null,
  facts = null,
  hooks = null,
  fallbackCache = null
) => {
  if (!child || child.type !== 'link_open' || brokenRefCandidate.start === -1) return null
  if (brokenRefCandidate.depth <= 0) {
    resetBrokenRefCandidateState(brokenRefCandidate)
    return null
  }
  const linkCloseMap = ensureBrokenRefLinkCloseMap(children, facts, hooks, fallbackCache)
  const closeIdx = linkCloseMap.get(childIdx) ?? -1
  if (closeIdx === -1) return null
  bumpPostprocessMetric(metrics, 'brokenRefFlow', 'candidate')
  bumpPostprocessMetric(metrics, 'brokenRefCandidateFlow', 'candidate')
  const flowResult = runBrokenRefCandidateRewrite(
    children,
    brokenRefCandidate,
    closeIdx,
    linkCloseMap,
    metrics,
    facts,
    hooks,
    fallbackCache
  )
  if (flowResult !== BROKEN_REF_FLOW_REPAIRED) {
    bumpPostprocessMetric(metrics, 'brokenRefFlow', flowResult)
    resetBrokenRefCandidateState(brokenRefCandidate)
    return null
  }
  bumpPostprocessMetric(metrics, 'brokenRefFlow', BROKEN_REF_FLOW_REPAIRED)
  return buildBrokenRefRepairPassResult(true, passSignals)
}

const runBrokenRefRepairPass = (children, scanState, metrics = null, facts = null, hooks = null) => {
  resetBrokenRefScanState(scanState)
  const brokenRefCandidate = resetBrokenRefCandidateState({})
  const passSignals = createBrokenRefPassSignals(facts)
  const fallbackCache = {
    linkCloseMap: undefined,
    wrapperPrefixStats: undefined
  }

  for (let j = 0; j < children.length; j++) {
    const child = children[j]
    if (!child) continue

    if (child.type === 'text' && child.content) {
      observeBrokenRefTextToken(passSignals, brokenRefCandidate, child.content, j, scanState)
    }

    observeBrokenRefPassTokenFlags(passSignals, child)
    const repaired = tryRepairBrokenRefCandidateAtLinkOpen(
      children,
      child,
      j,
      brokenRefCandidate,
      passSignals,
      metrics,
      facts,
      hooks,
      fallbackCache
    )
    if (repaired) return repaired
  }

  return buildBrokenRefRepairPassResult(false, passSignals)
}

const hasPotentialBrokenRefRepairPass = (children, scanState) => {
  resetBrokenRefScanState(scanState)
  for (let j = 0; j < children.length; j++) {
    const child = children[j]
    if (!child || child.type !== 'text' || !child.content) continue
    if (child.content.indexOf('[') === -1) continue
    if (scanBrokenRefStateWithOpenBracket(child.content, scanState).brokenEnd) {
      return true
    }
  }
  return false
}

const hasBrokenRefActiveFastPathTokenSignal = (wrapperSignals) => {
  if (!wrapperSignals) return false
  // Current broken-ref fast paths are all strong-token driven.
  return wrapperSignals.strongOpenInRange > 0 || wrapperSignals.strongCloseInRange > 0
}

const countGuardedBrokenRefRepairPasses = (children, scanState, facts = null, hooks = null) => {
  resetBrokenRefScanState(scanState)
  const brokenRefCandidate = resetBrokenRefCandidateState({})
  const fallbackCache = {
    linkCloseMap: undefined,
    wrapperPrefixStats: undefined
  }
  let repairPassCount = 0
  for (let j = 0; j < children.length; j++) {
    const child = children[j]
    if (!child) continue
    if (child.type === 'text' && child.content) {
      observeBrokenRefTextToken(null, brokenRefCandidate, child.content, j, scanState)
    }
    if (child.type !== 'link_open' || brokenRefCandidate.start === -1) continue
    if (brokenRefCandidate.depth <= 0) {
      resetBrokenRefCandidateState(brokenRefCandidate)
      continue
    }
    const linkCloseMap = ensureBrokenRefLinkCloseMap(children, facts, hooks, fallbackCache)
    const closeIdx = linkCloseMap.get(j) ?? -1
    if (closeIdx === -1) continue
    const segmentEnd = resolveBrokenRefSegmentEnd(children, brokenRefCandidate, closeIdx)
    // Count exactly the cases that pass the repair guard, without
    // dispatching a rewrite or incrementing the live metrics.
    const skipReason = resolveBrokenRefCandidateGuardFlow(
      children, brokenRefCandidate, segmentEnd, null, facts, hooks, fallbackCache
    )
    if (!skipReason) repairPassCount++
    resetBrokenRefCandidateState(brokenRefCandidate)
  }
  return repairPassCount
}

const buildBrokenRefRepairsResult = (changed, passSignals) => {
  return {
    changed,
    hasBracketText: passSignals.hasBracketText,
    hasEmphasis: passSignals.hasEmphasis,
    hasLinkClose: passSignals.hasLinkClose
  }
}

const runBrokenRefRepairs = (children, scanState, metrics = null, facts = null, hooks = null) => {
  if (!hasPotentialBrokenRefRepairPass(children, scanState)) {
    return buildBrokenRefRepairsResult(false, createBrokenRefPassSignals(facts))
  }

  let changed = false
  bumpPostprocessMetric(metrics, 'brokenRefPasses', 'budgeted')
  bumpPostprocessMetric(metrics, 'brokenRefPasses', 'executed')

  let pass = runBrokenRefRepairPass(children, scanState, metrics, facts, hooks)
  if (!pass.didRepair) {
    bumpPostprocessMetric(metrics, 'brokenRefPasses', 'stopped-no-repair')
    return buildBrokenRefRepairsResult(changed, pass)
  }

  changed = true
  bumpPostprocessMetric(metrics, 'brokenRefPasses', 'repaired')

  const remainingBudget = countGuardedBrokenRefRepairPasses(children, scanState, facts, hooks)
  if (remainingBudget > 0) {
    bumpPostprocessMetric(metrics, 'brokenRefPasses', 'budgeted', remainingBudget)
  }

  for (let i = 0; i < remainingBudget; i++) {
    bumpPostprocessMetric(metrics, 'brokenRefPasses', 'executed')
    pass = runBrokenRefRepairPass(children, scanState, metrics, facts, hooks)
    if (!pass.didRepair) {
      bumpPostprocessMetric(metrics, 'brokenRefPasses', 'stopped-no-repair')
      return buildBrokenRefRepairsResult(changed, pass)
    }
    bumpPostprocessMetric(metrics, 'brokenRefPasses', 'repaired')
  }
  const finalSignals = collectBrokenRefPassSignals(children, facts)
  return buildBrokenRefRepairsResult(changed, finalSignals)
}

export {
  runBrokenRefRepairs
}
