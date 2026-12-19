import { Token, cloneTextToken } from '../markdown-it-runtime.js'
import * as inlineFacts from './inline-facts.js'
import { runBrokenRefRepairs } from './broken-ref.js'
import {
  rebuildInlineLevelsFrom,
  fixEmOuterStrongSequence,
  fixLeadingAsteriskEm,
  fixTrailingStrong
} from '../token-core.js'
import {
  getRuntimeOpt,
  CHAR_ASTERISK,
  isEscapedMarkerAt,
  bumpPostprocessMetric,
  hasReferences,
  isAsciiWordCode,
  isSoftSpaceCode,
  cloneMap
} from '../token-utils.js'
import {
  hasMarkerChars,
  hasJapaneseContextInRange,
  hasEmphasisSignalInRange,
  scanInlinePostprocessSignals,
  INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE,
  INLINE_REPAIR_TAIL_AFTER_LINK,
  INLINE_REPAIR_LEADING_ASTERISK_EM,
  INLINE_REPAIR_TRAILING_STRONG,
  INLINE_REPAIR_BALANCE_SANITIZE
} from './guards.js'
import {
  tryFixTailPatternTokenOnly,
  tryFixTailDanglingStrongCloseTokenOnly
} from './fastpaths.js'
import { sanitizeEmStrongBalance } from './emphasis-balance.js'

const INLINE_REPAIR_ALL_EMPHASIS_FIXERS =
  INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE |
  INLINE_REPAIR_TAIL_AFTER_LINK |
  INLINE_REPAIR_LEADING_ASTERISK_EM |
  INLINE_REPAIR_TRAILING_STRONG |
  INLINE_REPAIR_BALANCE_SANITIZE

const getPostprocessMetrics = (state) => {
  if (!state || !state.env) return null
  const metrics = state.env.__strongJaPostprocessMetrics
  if (!metrics || typeof metrics !== 'object') return null
  return metrics
}

const buildInlinePostprocessFacts = (children, inlineContent, collectJapaneseContext) => {
  const facts = scanInlinePostprocessSignals(children, collectJapaneseContext)
  facts.hasBracketText = inlineContent.indexOf('[') !== -1 || inlineContent.indexOf(']') !== -1
  return facts
}

const tryRepairTailCandidate = (tokens, startIdx, isJapaneseMode, metrics, onChangeStart) => {
  const strongCloseIdx = startIdx + 1
  const endIdx = tokens.length - 1
  if (isJapaneseMode && !hasJapaneseContextInRange(tokens, startIdx, endIdx)) return false
  if (!hasEmphasisSignalInRange(tokens, startIdx, endIdx)) return false
  if (tryFixTailPatternTokenOnly(tokens, startIdx, endIdx)) {
    if (onChangeStart) onChangeStart(startIdx)
    bumpPostprocessMetric(metrics, 'tailFastPaths', 'tail-pattern')
    return true
  }
  if (tryFixTailDanglingStrongCloseTokenOnly(tokens, startIdx, strongCloseIdx)) {
    if (onChangeStart) onChangeStart(startIdx)
    bumpPostprocessMetric(metrics, 'tailFastPaths', 'tail-dangling-strong-close')
    return true
  }
  return false
}

const fixTailAfterLinkStrongClose = (tokens, isJapaneseMode, metrics, onChangeStart) => {
  // Both repairs require the first nonempty text after a link outside
  // strong to immediately precede a dangling strong_close.
  let strongDepth = 0
  let afterLink = false
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue
    if (token.type === 'strong_open') {
      strongDepth++
      afterLink = false
    } else if (token.type === 'strong_close') {
      if (strongDepth > 0) strongDepth--
      afterLink = false
    } else if (token.type === 'link_close') {
      afterLink = strongDepth === 0
    } else if (afterLink && token.type === 'text' && token.content) {
      afterLink = false
      if (tokens[i + 1]?.type === 'strong_close' &&
          tryRepairTailCandidate(tokens, i, isJapaneseMode, metrics, onChangeStart)) return true
    }
  }
  return false
}

const CHAR_BACKSLASH = 0x5C // \

const textEndsAsciiWord = (text) => {
  if (!text || text.length === 0) return false
  return isAsciiWordCode(text.charCodeAt(text.length - 1))
}

const textStartsAsciiWord = (text) => {
  if (!text || text.length === 0) return false
  return isAsciiWordCode(text.charCodeAt(0))
}

const findLastStandaloneStrongMarker = (content) => {
  if (!content || content.length < 2) return -1
  for (let pos = content.length - 2; pos >= 0; pos--) {
    if (content.charCodeAt(pos) !== CHAR_ASTERISK ||
        content.charCodeAt(pos + 1) !== CHAR_ASTERISK) {
      continue
    }
    const prev = pos > 0 ? content.charCodeAt(pos - 1) : 0
    const next = pos + 2 < content.length ? content.charCodeAt(pos + 2) : 0
    if (prev === CHAR_ASTERISK || next === CHAR_ASTERISK) continue
    if (prev === CHAR_BACKSLASH && isEscapedMarkerAt(content, pos)) continue
    return pos
  }
  return -1
}

const hasLeadingStandaloneStrongMarker = (content) => {
  if (!content || content.length < 2) return false
  if (content.charCodeAt(0) !== CHAR_ASTERISK || content.charCodeAt(1) !== CHAR_ASTERISK) return false
  if (content.length > 2 && content.charCodeAt(2) === CHAR_ASTERISK) return false
  return true
}

// Only build the replacement. Links and code keep their own guards and cursor rules.
const buildStrongReplacement = (tokens, first, last, prefix, leftInner, rightTail) => {
  const left = tokens[first - 1]
  const inner = tokens[first]
  const right = tokens[last + 1]
  const replacement = []
  if (prefix) replacement.push(cloneTextToken(left, prefix))

  const open = new Token('strong_open', 'strong', 1)
  open.markup = '**'
  open.map = cloneMap(left.map) || cloneMap(inner.map) || cloneMap(right.map)
  replacement.push(open)

  if (leftInner) replacement.push(cloneTextToken(left, leftInner))
  for (let j = first; j <= last; j++) replacement.push(tokens[j])

  const close = new Token('strong_close', 'strong', -1)
  close.markup = '**'
  close.map = cloneMap(right.map) || cloneMap(inner.map) || cloneMap(left.map)
  replacement.push(close)

  if (rightTail) replacement.push(cloneTextToken(right, rightTail))
  return replacement
}

const tryPromoteStrongAroundInlineLink = (tokens, strictAsciiStrongGuard = false, facts = null) => {
  if (!tokens || tokens.length < 3) return false
  let changed = false
  const originalLength = tokens.length
  let linkCloseMap
  for (let i = 1; i < tokens.length - 1; i++) {
    const linkOpen = tokens[i]
    if (!linkOpen || linkOpen.type !== 'link_open') continue
    // Each splice keeps the link pair intact and only shifts the unvisited suffix.
    // Retain the original pairs locally, but invalidate shared caches as usual.
    if (!linkCloseMap) linkCloseMap = inlineFacts.ensureLinkCloseMap(facts, tokens)
    const shift = tokens.length - originalLength
    const originalClose = linkCloseMap.get(i - shift)
    if (originalClose === undefined) continue
    const closeIdx = originalClose + shift
    if (closeIdx + 1 >= tokens.length) continue

    const left = tokens[i - 1]
    const right = tokens[closeIdx + 1]
    if (left?.type !== 'text' || !left.content ||
        right?.type !== 'text' || !hasLeadingStandaloneStrongMarker(right.content)) {
      i = closeIdx
      continue
    }
    const markerPos = findLastStandaloneStrongMarker(left.content)
    if (markerPos === -1) {
      i = closeIdx
      continue
    }

    const prefix = left.content.slice(0, markerPos)
    const leftInner = left.content.slice(markerPos + 2)
    if (leftInner && isSoftSpaceCode(leftInner.charCodeAt(0))) {
      i = closeIdx
      continue
    }
    const rightTail = right.content.slice(2)
    if (strictAsciiStrongGuard &&
        (textEndsAsciiWord(prefix) || textStartsAsciiWord(rightTail))) {
      i = closeIdx
      continue
    }

    const replacement = buildStrongReplacement(tokens, i, closeIdx, prefix, leftInner, rightTail)
    tokens.splice(i - 1, closeIdx - i + 3, ...replacement)
    changed = true
    inlineFacts.invalidateDerivedCaches(facts)
    inlineFacts.markLevelRebuildFrom(facts, i - 1)
    i = i - 1 + replacement.length - 1
  }
  return changed
}

const tryPromoteStrongAroundInlineCode = (
  tokens,
  strictAsciiCodeGuard = false,
  strictAsciiStrongGuard = false,
  facts = null
) => {
  if (!tokens || tokens.length < 3) return false
  let changed = false
  for (let i = 0; i <= tokens.length - 3; i++) {
    const left = tokens[i]
    const code = tokens[i + 1]
    const right = tokens[i + 2]
    if (!left || !code || !right) continue
    if (left.type !== 'text' || !left.content) continue
    if (code.type !== 'code_inline') continue
    if (right.type !== 'text' || !right.content) continue
    if (!hasLeadingStandaloneStrongMarker(right.content)) continue
    const markerPos = findLastStandaloneStrongMarker(left.content)
    if (markerPos === -1) continue

    const prefix = left.content.slice(0, markerPos)
    const leftInner = left.content.slice(markerPos + 2)
    const rightTail = right.content.slice(2)
    if (strictAsciiStrongGuard &&
        (textEndsAsciiWord(prefix) || textStartsAsciiWord(rightTail))) {
      continue
    }
    if (strictAsciiCodeGuard &&
        leftInner &&
        isSoftSpaceCode(leftInner.charCodeAt(0)) &&
        code.content &&
        isAsciiWordCode(code.content.charCodeAt(0))) {
      continue
    }

    const replacement = buildStrongReplacement(tokens, i + 1, i + 1, prefix, leftInner, rightTail)
    tokens.splice(i, 3, ...replacement)
    changed = true
    inlineFacts.invalidateDerivedCaches(facts)
    inlineFacts.markLevelRebuildFrom(facts, i)
    i += replacement.length - 1
  }
  return changed
}

const tryActivateInlineEmphasis = (
  children,
  facts,
  strictAsciiCodeGuard,
  strictAsciiStrongGuard
) => {
  // Both promotions require a literal ** in a text token next to the link or code.
  if (!facts.hasTextStrongMarker) return false
  if (facts.hasLinkOpen &&
      facts.hasLinkClose &&
      tryPromoteStrongAroundInlineLink(children, strictAsciiStrongGuard, facts)) {
    facts.hasEmphasis = true
    return true
  }
  if (facts.hasBracketText || facts.hasLinkOpen || facts.hasLinkClose) return false
  if (!facts.hasCodeInline) return false
  if (tryPromoteStrongAroundInlineCode(children, strictAsciiCodeGuard, strictAsciiStrongGuard, facts)) {
    facts.hasEmphasis = true
    return true
  }
  return false
}

const shouldRunInlineBrokenRefRepair = (facts, inlineContent, state) => {
  if (!facts || !facts.hasLinkOpen || !facts.hasLinkClose || !facts.hasBracketText) return false
  if (inlineContent.indexOf('***') !== -1) return false
  // Only repair emphasis around existing links. The host owns reference
  // matching, metadata and the shared link/image expansion budget.
  return hasReferences(state)
}

const runInlineBrokenRefRepairStage = (children, facts, inlineContent, state) => {
  if (!shouldRunInlineBrokenRefRepair(facts, inlineContent, state)) return false
  const scanState = { depth: 0, brokenEnd: false, tailOpen: -1 }
  const repairs = runBrokenRefRepairs(
    children,
    scanState,
    getPostprocessMetrics(state),
    facts,
    inlineFacts
  )
  facts.hasEmphasis = repairs.hasEmphasis
  facts.hasLinkClose = repairs.hasLinkClose
  return repairs.changed
}

const runInlineEmphasisRepairStage = (
  children,
  facts,
  state,
  isJapaneseMode,
  forceBalanceSanitize = false
) => {
  if (!facts.hasEmphasis) return false
  let changed = false
  const markChangedFrom = (startIdx) => inlineFacts.markLevelRebuildFrom(facts, startIdx)
  const metrics = getPostprocessMetrics(state)
  const repairMask = forceBalanceSanitize
    ? INLINE_REPAIR_ALL_EMPHASIS_FIXERS
    : facts.repairMask
  if ((repairMask & INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE) &&
      fixEmOuterStrongSequence(children, markChangedFrom)) {
    changed = true
    bumpPostprocessMetric(metrics, 'emphasisFixers', 'em-outer-strong-sequence')
  }
  if (facts.hasLinkClose) {
    if ((repairMask & INLINE_REPAIR_TAIL_AFTER_LINK) &&
        fixTailAfterLinkStrongClose(children, isJapaneseMode, metrics, markChangedFrom)) {
      changed = true
    }
    if ((repairMask & INLINE_REPAIR_LEADING_ASTERISK_EM) &&
        fixLeadingAsteriskEm(children, state.md.utils.isWhiteSpace, markChangedFrom)) {
      changed = true
      bumpPostprocessMetric(metrics, 'emphasisFixers', 'leading-asterisk-em')
    }
  }
  if ((repairMask & INLINE_REPAIR_TRAILING_STRONG) &&
      fixTrailingStrong(children, markChangedFrom)) {
    changed = true
    bumpPostprocessMetric(metrics, 'emphasisFixers', 'trailing-strong')
  }
  const shouldAttemptSanitize = forceBalanceSanitize ||
    changed ||
    facts.hasAsteriskWrapperImbalance ||
    (repairMask & INLINE_REPAIR_BALANCE_SANITIZE)
  if (!shouldAttemptSanitize) {
    bumpPostprocessMetric(metrics, 'emphasisSanitize', 'skipped-balanced')
    return changed
  }
  bumpPostprocessMetric(metrics, 'emphasisSanitize', 'attempted')
  if (forceBalanceSanitize || changed) {
    bumpPostprocessMetric(metrics, 'emphasisSanitize', 'attempted-after-change')
  } else {
    bumpPostprocessMetric(metrics, 'emphasisSanitize', 'attempted-pre-scan-risk')
  }
  if (sanitizeEmStrongBalance(children, markChangedFrom)) {
    changed = true
    bumpPostprocessMetric(metrics, 'emphasisFixers', 'sanitize-em-strong-balance')
    bumpPostprocessMetric(metrics, 'emphasisSanitize', 'repaired')
  } else {
    bumpPostprocessMetric(metrics, 'emphasisSanitize', 'no-change')
  }
  return changed
}

const shouldSkipInlinePostprocessToken = (facts, isJapaneseMode) => {
  if (!facts.hasEmphasis &&
      !facts.hasLinkOpen &&
      !facts.hasLinkClose &&
      !facts.hasCodeInline) {
    return true
  }
  if (isJapaneseMode && !facts.hasJapaneseContext) {
    return true
  }
  return false
}

const runInlineCoreRepairStages = (children, facts, inlineContent, state, opt) => {
  let changed = false
  if (!facts.hasEmphasis && tryActivateInlineEmphasis(
    children,
    facts,
    opt.__strongJaStrictAsciiCodeGuard,
    opt.__strongJaStrictAsciiStrongGuard
  )) {
    changed = true
  } else if (!facts.hasEmphasis && !facts.hasBracketText) {
    return false
  }
  if (runInlineBrokenRefRepairStage(children, facts, inlineContent, state)) changed = true
  if (runInlineEmphasisRepairStage(children, facts, state, opt.__strongJaIsJapaneseMode, changed)) changed = true
  return changed
}

const processInlinePostprocessToken = (children, inlineContent, state, opt) => {
  const isJapaneseMode = opt.__strongJaIsJapaneseMode
  const facts = buildInlinePostprocessFacts(children, inlineContent, isJapaneseMode)
  if (shouldSkipInlinePostprocessToken(facts, isJapaneseMode)) return
  const changed = runInlineCoreRepairStages(children, facts, inlineContent, state, opt)
  if (changed) rebuildInlineLevelsFrom(children, facts.rebuildLevelStart)
}

const processInlinePostprocessStateTokens = (state, opt) => {
  for (let i = 0; i < state.tokens.length; i++) {
    const token = state.tokens[i]
    // Earlier core rules can supply inline content absent from state.src.
    if (!token || token.type !== 'inline') continue
    const inlineContent = token.content
    if (typeof inlineContent !== 'string' || !hasMarkerChars(inlineContent)) continue
    const children = token.children
    if (children && children.length) processInlinePostprocessToken(children, inlineContent, state, opt)
  }
}

const registerTokenPostprocess = (md, baseOpt) => {
  if (md.__strongJaTokenPostprocessRegistered) return
  md.__strongJaTokenPostprocessRegistered = true
  md.core.ruler.after('inline', 'strong_ja_token_postprocess', (state) => {
    if (!state || !state.tokens) return
    const opt = getRuntimeOpt(state, baseOpt)
    if (!opt.__strongJaPostprocessActive) return
    processInlinePostprocessStateTokens(state, opt)
  })
}

export { registerTokenPostprocess }
