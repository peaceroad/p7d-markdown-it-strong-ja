import { codePointAtSafe, codePointSize, isJapaneseChar } from '../token-utils.js'

const NON_ASCII = /[^\x00-\x7F]/
const INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE = 1 << 0
const INLINE_REPAIR_TAIL_AFTER_LINK = 1 << 1
const INLINE_REPAIR_LEADING_ASTERISK_EM = 1 << 2
const INLINE_REPAIR_TRAILING_STRONG = 1 << 3
const INLINE_REPAIR_BALANCE_SANITIZE = 1 << 4

const isEmphasisType = type => type === 'strong_open' || type === 'strong_close' ||
  type === 'em_open' || type === 'em_close'

const hasAsteriskMarkup = token => typeof token.markup !== 'string' || !token.markup.includes('_')
const isAsteriskEmphasisToken = token => isEmphasisType(token?.type) && hasAsteriskMarkup(token)

const tokenHasJapaneseChars = (token) => {
  if (!token || (token.type !== 'text' && token.type !== 'code_inline') ||
      typeof token.content !== 'string' || !token.content) {
    return false
  }
  const content = token.content
  // Skip the ASCII prefix without decoding each code point in JavaScript.
  const start = content.charCodeAt(0) < 0x80 ? content.search(NON_ASCII) : 0
  for (let i = start; i >= 0 && i < content.length;) {
    const code = codePointAtSafe(content, i)
    if (isJapaneseChar(code)) return true
    i += codePointSize(code)
  }
  return false
}

// The general pre-scan also considers code and link labels. A literal
// pair around code needs evidence from the surrounding prose instead.
// Inspect only inlines with code and **, once for all candidates.
const hasCodePromotionContext = (tokens, facts, isJapaneseMode) => {
  let hasContext = !isJapaneseMode
  let linkDepth = 0
  for (const token of tokens) {
    if (token?.type === 'link_open') {
      linkDepth++
    } else if (token?.type === 'link_close') {
      if (--linkDepth < 0) return false
    } else if (!linkDepth && token?.type === 'text' && token.content) {
      // A resolved link is safe to skip. Keep ambiguous, unresolved
      // brackets in the text under markdown-it's control.
      if (facts.hasBracketText && (token.content.includes('[') || token.content.includes(']'))) return false
      if (!hasContext && tokenHasJapaneseChars(token)) hasContext = true
      if (hasContext && !facts.hasBracketText && !facts.hasLinkOpen && !facts.hasLinkClose) return true
    }
  }
  return hasContext && linkDepth === 0
}

const hasJapaneseContextInRange = (tokens, startIdx, endIdx) => {
  if (!tokens || startIdx < 0 || endIdx < startIdx) return false
  for (let i = startIdx; i <= endIdx && i < tokens.length; i++) {
    const token = tokens[i]
    if (tokenHasJapaneseChars(token)) return true
  }
  return false
}

const buildAsteriskWrapperPrefixStats = (tokens) => {
  const len = Array.isArray(tokens) ? tokens.length : 0
  const strongDepthPrefix = new Array(len + 1)
  const emDepthPrefix = new Array(len + 1)
  let strongDepth = 0
  let emDepthCount = 0
  strongDepthPrefix[0] = 0
  emDepthPrefix[0] = 0
  for (let i = 0; i < len; i++) {
    const token = tokens[i]
    if (token && token.type && isAsteriskEmphasisToken(token)) {
      if (token.type === 'strong_open') {
        strongDepth++
      } else if (token.type === 'strong_close') {
        if (strongDepth > 0) strongDepth--
      } else if (token.type === 'em_open') {
        emDepthCount++
      } else if (token.type === 'em_close') {
        if (emDepthCount > 0) emDepthCount--
      }
    }
    strongDepthPrefix[i + 1] = strongDepth
    emDepthPrefix[i + 1] = emDepthCount
  }
  return {
    strongDepth: strongDepthPrefix,
    emDepth: emDepthPrefix
  }
}

// Both supported rewrites require a parsed asterisk strong token. Literal
// ** runs alone cannot match either shape. Count opens/closes once, keeping
// an early unmatched close visible even if a later open evens the totals.
const buildBrokenRefWrapperRangeSignals = (tokens, startIdx, endIdx, firstTextOffset = 0) => {
  let hasTextMarker = false
  let hasNoise = false
  let unmatchedClose = false
  let strongOpen = 0
  let strongClose = 0
  let emOpen = 0
  let emClose = 0
  for (let i = startIdx; i <= endIdx && i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue
    const type = token.type
    if (type === 'text' && token.content) {
      const text = token.content
      const from = i === startIdx ? firstTextOffset : 0
      if (!hasTextMarker) hasTextMarker = text.includes('*', from)
      // A long star run anywhere in the first token makes the range ambiguous.
      if (!hasNoise) hasNoise = text.includes('***') || text.includes('_', from)
    } else if (type === 'code_inline') {
      hasNoise = true
    } else if (isAsteriskEmphasisToken(token)) {
      if (type === 'strong_open') strongOpen++
      else if (type === 'em_open') emOpen++
      else if (type === 'strong_close') {
        if (++strongClose > strongOpen) unmatchedClose = true
      } else if (++emClose > emOpen) unmatchedClose = true
    } else if (isEmphasisType(type) && (token.markup === '_' || token.markup === '__')) {
      hasNoise = true
    }
  }
  return {
    hasTextMarker,
    hasStrong: strongOpen > 0 || strongClose > 0,
    hasOpen: strongOpen > 0 || emOpen > 0,
    hasNoise,
    hasImbalance: unmatchedClose || strongOpen !== strongClose || emOpen !== emClose,
    strongCloseOnly: strongClose > 0 && strongOpen === 0,
    emCloseOnly: emClose > 0 && emOpen === 0
  }
}

const scanInlinePostprocessSignals = (children, collectJapaneseContext = false) => {
  let hasEmphasis = false
  let hasOtherEmphasis = false
  let hasLinkOpen = false
  let hasLinkClose = false
  let hasCodeInline = false
  let hasJapaneseContext = false
  let hasTextStrongMarker = false
  let hasTextOpenBracket = false
  let hasStrongOpen = false
  let hasStrongClose = false
  let nestedEm = false
  let linkEndsWithEm = false
  let previousType
  let emCloseCount = 0
  let hasAsteriskWrapperImbalance = false
  let emphasisStack = null
  for (let j = 0; j < children.length; j++) {
    const child = children[j]
    if (!child) continue
    const type = child.type
    if (collectJapaneseContext && !hasJapaneseContext && tokenHasJapaneseChars(child)) {
      hasJapaneseContext = true
    }
    // Match nextNonEmptyIndex in the fixers. Empty text between wrappers
    // does not break adjacency, but whitespace and other tokens do.
    if (type === 'text') {
      if (!child.content) continue
      if (!hasTextStrongMarker && child.content.includes('**')) hasTextStrongMarker = true
      if (!hasTextOpenBracket && child.content.includes('[')) hasTextOpenBracket = true
    }
    const previous = previousType
    previousType = type
    if (isEmphasisType(type)) {
      if (!hasAsteriskMarkup(child)) {
        hasOtherEmphasis = true
        previousType = undefined
        continue
      }
      hasEmphasis = true
      if (type === 'strong_open') hasStrongOpen = true
      else if (type === 'strong_close') hasStrongClose = true
      else if (type === 'em_open' && previous === 'em_open') nestedEm = true
      else if (type === 'em_close') emCloseCount++
      if (!hasAsteriskWrapperImbalance) {
        if (type === 'strong_open' || type === 'em_open') {
          if (emphasisStack === null) emphasisStack = []
          emphasisStack.push(type)
        } else {
          const expected = type === 'strong_close' ? 'strong_open' : 'em_open'
          if (emphasisStack && emphasisStack[emphasisStack.length - 1] === expected) {
            emphasisStack.pop()
          } else {
            hasAsteriskWrapperImbalance = true
          }
        }
      }
    } else if (type === 'link_open') {
      hasLinkOpen = true
    } else if (type === 'link_close') {
      hasLinkClose = true
      if (previous === 'em_close') linkEndsWithEm = true
    } else if (type === 'code_inline') {
      hasCodeInline = true
    }
  }
  if (!hasAsteriskWrapperImbalance && emphasisStack && emphasisStack.length > 0) {
    hasAsteriskWrapperImbalance = true
  }
  let repairMask = 0
  if (nestedEm && emCloseCount >= 2 && hasStrongOpen) {
    repairMask |= INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE
  }
  if (hasLinkClose && hasStrongClose) {
    repairMask |= INLINE_REPAIR_TAIL_AFTER_LINK
  }
  if (linkEndsWithEm) {
    repairMask |= INLINE_REPAIR_LEADING_ASTERISK_EM
  }
  if (nestedEm && emCloseCount >= 2 && hasTextStrongMarker) {
    repairMask |= INLINE_REPAIR_TRAILING_STRONG
  }
  if (hasAsteriskWrapperImbalance) {
    repairMask |= INLINE_REPAIR_BALANCE_SANITIZE
  }
  return {
    hasEmphasis,
    hasOtherEmphasis,
    hasLinkOpen,
    hasLinkClose,
    hasCodeInline,
    hasJapaneseContext,
    hasTextStrongMarker,
    hasTextOpenBracket,
    repairMask,
    hasAsteriskWrapperImbalance
  }
}

export {
  isAsteriskEmphasisToken,
  hasCodePromotionContext,
  hasJapaneseContextInRange,
  buildAsteriskWrapperPrefixStats,
  buildBrokenRefWrapperRangeSignals,
  scanInlinePostprocessSignals,
  INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE,
  INLINE_REPAIR_TAIL_AFTER_LINK,
  INLINE_REPAIR_LEADING_ASTERISK_EM,
  INLINE_REPAIR_TRAILING_STRONG,
  INLINE_REPAIR_BALANCE_SANITIZE
}
