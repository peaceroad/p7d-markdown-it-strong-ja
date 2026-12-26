import { Token, cloneTextToken } from '../markdown-it-runtime.js'
import * as inlineFacts from './inline-facts.js'
import { runBrokenRefRepairs } from './broken-ref.js'
import {
  rebuildInlineLevelsFrom,
  writeExpandedRange,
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
  hasCodePromotionContext,
  hasJapaneseContextInRange,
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

const tryRepairTailCandidate = (tokens, startIdx, isJapaneseMode, metrics, onChangeStart) => {
  const strongCloseIdx = startIdx + 1
  const endIdx = tokens.length - 1
  // The caller found a strong_close. Both repairs reject other markers.
  const markup = tokens[strongCloseIdx].markup
  if (markup && markup !== '**') return false
  if (isJapaneseMode && !hasJapaneseContextInRange(tokens, startIdx, endIdx)) return false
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

const hasLeadingStandaloneStrongMarker = content => content?.startsWith('**') && content[2] !== '*'

// Read every candidate at its original index. Buffer only the edited
// interval so the untouched suffix moves at most once, even on dense input.
const tryActivateInlineEmphasis = (tokens, facts, opt) => {
  if (!facts.hasTextStrongMarker || tokens.length < 3) return false
  const promoteLinks = !facts.hasEmphasis && facts.hasLinkOpen && facts.hasLinkClose
  const promoteCode = facts.hasCodeInline && !facts.hasAsteriskWrapperImbalance &&
    hasCodePromotionContext(tokens, facts, opt.__strongJaIsJapaneseMode)
  if (!promoteLinks && !promoteCode) return false

  let pairs
  let output
  let start = -1
  let through = -1
  for (let i = 0; i < tokens.length - 1; i++) {
    const first = i
    const inner = tokens[first]
    const isLink = inner?.type === 'link_open'
    if (isLink) {
      // Never inspect a label as standalone code, even on an initial
      // link without a preceding text token.
      pairs ??= inlineFacts.ensureLinkCloseMap(facts, tokens)
      const close = pairs.get(first)
      if (close === undefined) continue
      i = close
      if (!promoteLinks || close + 1 >= tokens.length) continue
    } else if (!promoteCode || inner?.type !== 'code_inline') {
      continue
    }
    if (first === 0) continue

    // A single text token can end one span and start the next. Only its
    // unconsumed tail is available. A rejected candidate must leave it intact.
    const shared = first - 1 === through
    const left = shared ? output[output.length - 1] : tokens[first - 1]
    const right = tokens[i + 1]
    if (left?.type !== 'text' || !left.content ||
        right?.type !== 'text' || !hasLeadingStandaloneStrongMarker(right.content)) continue
    const marker = findLastStandaloneStrongMarker(left.content)
    if (marker === -1) continue
    const innerStart = marker + 2
    const hasInner = innerStart < left.content.length
    // Check boundaries before allocating substrings. With existing emphasis,
    // only wrap a bare code span directly surrounded by literal markers.
    if (facts.hasEmphasis && hasInner) continue
    if (opt.__strongJaStrictAsciiStrongGuard &&
        ((marker > 0 && isAsciiWordCode(left.content.charCodeAt(marker - 1))) ||
         (right.content.length > 2 && isAsciiWordCode(right.content.charCodeAt(2))))) continue
    if (hasInner && isSoftSpaceCode(left.content.charCodeAt(innerStart)) &&
        (isLink || (opt.__strongJaStrictAsciiCodeGuard && inner.content && isAsciiWordCode(inner.content.charCodeAt(0))))) continue

    if (!output) {
      output = []
      start = first - 1
    } else if (shared) {
      output.pop()
    } else {
      for (let j = through + 1; j < first - 1; j++) output.push(tokens[j])
    }
    if (marker > 0) output.push(cloneTextToken(left, left.content.slice(0, marker)))
    const open = new Token('strong_open', 'strong', 1)
    open.markup = '**'
    open.map = cloneMap(left.map) || cloneMap(inner.map) || cloneMap(right.map)
    output.push(open)
    if (hasInner) output.push(cloneTextToken(left, left.content.slice(innerStart)))
    for (let j = first; j <= i; j++) output.push(tokens[j])
    const close = new Token('strong_close', 'strong', -1)
    close.markup = '**'
    close.map = cloneMap(right.map) || cloneMap(inner.map) || cloneMap(left.map)
    output.push(close)
    if (right.content.length > 2) output.push(cloneTextToken(right, right.content.slice(2)))
    through = i + 1
  }

  if (!output) return false
  writeExpandedRange(tokens, start, through + 1, output)
  inlineFacts.invalidateDerivedCaches(facts)
  inlineFacts.markLevelRebuildFrom(facts, start)
  facts.hasEmphasis = true
  return true
}

const shouldRunInlineBrokenRefRepair = (facts, inlineContent, state) => {
  // A resolved link can account for all the brackets in inlineContent.
  // Promotion only splits existing text, so it cannot introduce a new '['.
  if (!facts.hasTextOpenBracket || !facts.hasLinkOpen || !facts.hasLinkClose || !facts.hasBracketText) return false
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
    // A balanced asterisk-only stream cannot have a stray strong_close.
    // The preceding fixer may have moved a boundary since the pre-scan.
    if ((repairMask & INLINE_REPAIR_TAIL_AFTER_LINK) &&
        (changed || forceBalanceSanitize || facts.hasAsteriskWrapperImbalance || facts.hasOtherEmphasis) &&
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
  const shouldAttemptSanitize = forceBalanceSanitize || changed || (repairMask & INLINE_REPAIR_BALANCE_SANITIZE)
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
  const hadWrappers = facts.hasEmphasis || facts.hasOtherEmphasis
  const promoted = tryActivateInlineEmphasis(children, facts, opt)
  if (!facts.hasEmphasis && !facts.hasBracketText) return false
  const repaired = runInlineBrokenRefRepairStage(children, facts, inlineContent, state)
  // Promotion alone inserts disjoint strong pairs. With no earlier emphasis
  // (including underscores), there is no old wrapper to move or rebalance.
  if (promoted && !hadWrappers && !repaired) {
    bumpPostprocessMetric(getPostprocessMetrics(state), 'emphasisSanitize', 'skipped-balanced')
    return true
  }
  const changed = promoted || repaired
  return runInlineEmphasisRepairStage(children, facts, state, opt.__strongJaIsJapaneseMode, changed) || changed
}

const processInlinePostprocessToken = (children, inlineContent, state, opt) => {
  const isJapaneseMode = opt.__strongJaIsJapaneseMode
  const facts = scanInlinePostprocessSignals(children, isJapaneseMode)
  if (shouldSkipInlinePostprocessToken(facts, isJapaneseMode)) return
  facts.hasBracketText = (facts.hasCodeInline || facts.hasTextOpenBracket) &&
    (inlineContent.includes('[') || inlineContent.includes(']'))
  const changed = runInlineCoreRepairStages(children, facts, inlineContent, state, opt)
  if (changed) rebuildInlineLevelsFrom(children, facts.rebuildLevelStart)
}

const processInlinePostprocessStateTokens = (state, opt) => {
  for (let i = 0; i < state.tokens.length; i++) {
    const token = state.tokens[i]
    // Earlier core rules can supply inline content absent from state.src.
    if (!token || token.type !== 'inline') continue
    const inlineContent = token.content
    if (typeof inlineContent !== 'string' || !inlineContent.includes('*')) continue
    const children = token.children
    if (children && children.length) processInlinePostprocessToken(children, inlineContent, state, opt)
  }
}

const registerTokenPostprocess = (md, baseOpt) => {
  if (md.__strongJaTokenPostprocessRegistered) return
  md.__strongJaTokenPostprocessRegistered = true
  // enable/disable and at() update the existing rule records in place.
  const emphasis = md.inline.ruler.__rules__.find(rule => rule.name === 'emphasis')
  const emphasisPost = md.inline.ruler2.__rules__.find(rule => rule.name === 'emphasis')
  md.core.ruler.after('inline', 'strong_ja_token_postprocess', (state) => {
    if (!state || !state.tokens) return
    const opt = getRuntimeOpt(state, baseOpt)
    if (!opt.__strongJaPostprocessActive || !emphasis?.enabled || !emphasisPost?.enabled) return
    processInlinePostprocessStateTokens(state, opt)
  })
}

export { registerTokenPostprocess }
