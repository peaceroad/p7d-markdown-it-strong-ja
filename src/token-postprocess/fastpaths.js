import { Token, cloneTextToken } from '../markdown-it-runtime.js'
import { cloneMap } from '../token-utils.js'

const toStrongToken = (token, isOpen) => {
  if (!token) return
  token.type = isOpen ? 'strong_open' : 'strong_close'
  token.tag = 'strong'
  token.nesting = isOpen ? 1 : -1
  token.markup = '**'
}

const createStrongBoundaryToken = (isOpen, mapToken) => {
  const token = new Token(isOpen ? 'strong_open' : 'strong_close', 'strong', isOpen ? 1 : -1)
  token.markup = '**'
  const map = mapToken && mapToken.map ? cloneMap(mapToken.map) : null
  if (map) token.map = map
  return token
}

const isTextToken = (token, requireContent = false) => {
  if (!token || token.type !== 'text') return false
  return !requireContent || !!token.content
}

const tryFixTailPatternTokenOnly = (tokens, startIdx, endIdx) => {
  if (!tokens || startIdx < 0 || endIdx < startIdx) return false
  if ((endIdx - startIdx) < 14) return false

  const t0 = tokens[startIdx]
  const t1 = tokens[startIdx + 1]
  const t2 = tokens[startIdx + 2]
  const t3 = tokens[startIdx + 3]
  const t4 = tokens[startIdx + 4]
  const t5 = tokens[startIdx + 5]
  const t6 = tokens[startIdx + 6]
  const t7 = tokens[startIdx + 7]
  const t8 = tokens[startIdx + 8]
  const t9 = tokens[startIdx + 9]
  const t10 = tokens[startIdx + 10]
  const t11 = tokens[startIdx + 11]
  const t12 = tokens[startIdx + 12]
  const t13 = tokens[startIdx + 13]
  const t14 = tokens[startIdx + 14]

  if (!isTextToken(t0)) return false
  if (!t1 || t1.type !== 'strong_close') return false
  if (!isTextToken(t2, true)) return false
  if (!t3 || t3.type !== 'em_open') return false
  if (!isTextToken(t4)) return false
  if (!t5 || t5.type !== 'strong_open') return false
  if (!isTextToken(t6, true)) return false
  if (!t7 || t7.type !== 'strong_close') return false
  if (!isTextToken(t8)) return false
  if (!t9 || t9.type !== 'em_close') return false
  if (!isTextToken(t10, true)) return false
  if (!t11 || t11.type !== 'em_open') return false
  if (!isTextToken(t12, true)) return false
  if (!t13 || t13.type !== 'em_close') return false
  if (!isTextToken(t14, true)) return false

  if (t1.markup !== '**' || t5.markup !== '**' || t7.markup !== '**' ||
      t3.markup !== '*' || t9.markup !== '*' || t11.markup !== '*' || t13.markup !== '*') return false

  const splitPos = t14.content.indexOf('**')
  if (splitPos <= 0) return false
  const beforeTailMarker = t14.content.slice(0, splitPos)
  const afterTailMarker = t14.content.slice(splitPos + 2)
  toStrongToken(t1, true)
  t14.content = beforeTailMarker

  const replacement = [
    t0,
    t1,
    t2,
    createStrongBoundaryToken(false, t2),
    t3,
    t4,
    t6,
    t8,
    t9,
    createStrongBoundaryToken(true, t10),
    t10,
    t11,
    t12,
    t13,
    t14,
    createStrongBoundaryToken(false, t14)
  ]
  if (afterTailMarker) replacement.push(cloneTextToken(t14, afterTailMarker))
  tokens.splice(startIdx, 15, ...replacement)
  return true
}

const tryFixTailDanglingStrongCloseTokenOnly = (tokens, startIdx, strongCloseIdx) => {
  if (!tokens || startIdx < 0 || strongCloseIdx <= startIdx || strongCloseIdx >= tokens.length) return false
  if (strongCloseIdx !== startIdx + 1) return false
  const head = tokens[startIdx]
  const close = tokens[strongCloseIdx]
  if (!head || head.type !== 'text') return false
  if (!close || close.type !== 'strong_close') return false
  if (close.markup && close.markup !== '**') return false

  const tail = tokens[strongCloseIdx + 1]
  const closeMarkup = close.markup || '**'
  const tailText = tail && tail.type === 'text' ? (tail.content || '') : ''
  head.content = (head.content || '') + closeMarkup + tailText

  if (tail && tail.type === 'text') {
    tokens.splice(strongCloseIdx, 2)
  } else {
    tokens.splice(strongCloseIdx, 1)
  }
  return true
}

// Each matcher below validates the full shape and returns the link opening index.
// Keep markup and nested-emphasis checks here to distinguish rejected matches.
const tryFixBrokenRefStrongAroundLinkTokenOnly = (tokens, startIdx, endIdx, linkOpenIdx) => {
  const earlyStrongClose = tokens[startIdx + 1]
  const middleText = tokens[startIdx + 2]
  const innerStrongOpen = tokens[startIdx + 3]
  if (tokens[startIdx - 1].markup !== '**' ||
      (earlyStrongClose.markup && earlyStrongClose.markup !== '**') ||
      (innerStrongOpen.markup && innerStrongOpen.markup !== '**')) {
    return false
  }

  const tailText = tokens[endIdx - 1]
  const tailStrongClose = tokens[endIdx]
  if (tailStrongClose.markup && tailStrongClose.markup !== '**') return false

  tailText.content = (tailText.content || '') + '**'
  // Make room for the spacer by shifting the link and tail text one slot.
  // The final strong_close moves into the prefix, so the size stays fixed.
  tokens.copyWithin(linkOpenIdx + 1, linkOpenIdx, endIdx)
  tokens[startIdx + 1] = innerStrongOpen
  tokens[startIdx + 3] = tailStrongClose
  tokens[linkOpenIdx] = cloneTextToken(middleText, '')
  return true
}

const tryFixBrokenRefLeadingCloseThenInnerStrongBeforeLinkTokenOnly = (tokens, startIdx, endIdx, linkOpenIdx) => {
  const leadingStrongClose = tokens[startIdx + 1]
  const innerStrongOpen = tokens[startIdx + 3]
  const innerText = tokens[startIdx + 4]
  const innerStrongClose = tokens[startIdx + 5]

  if ((leadingStrongClose.markup && leadingStrongClose.markup !== '**') ||
      (innerStrongOpen.markup && innerStrongOpen.markup !== '**') ||
      (innerStrongClose.markup && innerStrongClose.markup !== '**')) {
    return false
  }

  for (let i = linkOpenIdx; i <= endIdx; i++) {
    const token = tokens[i]
    if (!token || !token.type) continue
    if (token.type === 'em_open' ||
        token.type === 'em_close' ||
        token.type === 'strong_open' ||
        token.type === 'strong_close') {
      return false
    }
  }

  toStrongToken(leadingStrongClose, true)
  toStrongToken(innerStrongOpen, false)
  innerText.content = (innerText.content || '') + (innerStrongClose.markup || '**')

  // The prefix and the entire link stay intact.
  tokens.splice(startIdx + 5, linkOpenIdx - (startIdx + 5))
  return true
}

const matchStrongAroundLink = (tokens, startIdx, endIdx, linkCloseMap) => {
  if (!tokens || startIdx < 1 || endIdx <= startIdx + 6) return -1
  const outerOpen = tokens[startIdx - 1]
  const headText = tokens[startIdx]
  const earlyStrongClose = tokens[startIdx + 1]
  const middleText = tokens[startIdx + 2]
  const innerStrongOpen = tokens[startIdx + 3]
  const linkOpen = tokens[startIdx + 4]
  if (!outerOpen || outerOpen.type !== 'strong_open') return -1
  if (!headText || headText.type !== 'text' || !headText.content) return -1
  if (!earlyStrongClose || earlyStrongClose.type !== 'strong_close') return -1
  if (!middleText || middleText.type !== 'text' || !middleText.content) return -1
  if (!innerStrongOpen || innerStrongOpen.type !== 'strong_open') return -1
  if (!linkOpen || linkOpen.type !== 'link_open') return -1
  const linkOpenIdx = startIdx + 4
  const closeIdx = linkCloseMap ? (linkCloseMap.get(linkOpenIdx) ?? -1) : -1
  if (closeIdx === -1) return -1
  const tailTextIdx = closeIdx + 1
  const tailStrongCloseIdx = closeIdx + 2
  if (tailStrongCloseIdx !== endIdx) return -1
  const tailText = tokens[tailTextIdx]
  const tailStrongClose = tokens[tailStrongCloseIdx]
  if (!tailText || tailText.type !== 'text') return -1
  if (!tailStrongClose || tailStrongClose.type !== 'strong_close') return -1
  return linkOpenIdx
}

const matchLeadingCloseThenInnerStrong = (tokens, startIdx, endIdx, linkCloseMap) => {
  if (!tokens || startIdx < 0 || endIdx <= startIdx + 6) return -1
  const leadText = tokens[startIdx]
  const leadingStrongClose = tokens[startIdx + 1]
  const headText = tokens[startIdx + 2]
  const innerStrongOpen = tokens[startIdx + 3]
  const innerText = tokens[startIdx + 4]
  const innerStrongClose = tokens[startIdx + 5]
  if (!leadText || leadText.type !== 'text' || !leadText.content || leadText.content.indexOf('[') === -1) return -1
  if (!leadingStrongClose || leadingStrongClose.type !== 'strong_close') return -1
  if (!headText || headText.type !== 'text' || !headText.content || headText.content.indexOf('[') === -1) return -1
  if (!innerStrongOpen || innerStrongOpen.type !== 'strong_open') return -1
  if (!innerText || innerText.type !== 'text') return -1
  if (!innerStrongClose || innerStrongClose.type !== 'strong_close') return -1
  let linkOpenIdx = -1
  for (let i = startIdx + 6; i <= endIdx; i++) {
    const token = tokens[i]
    if (!token || token.type === 'text') continue
    if (token.type !== 'link_open') return -1
    linkOpenIdx = i
    break
  }
  if (linkOpenIdx === -1) return -1
  const closeIdx = linkCloseMap ? (linkCloseMap.get(linkOpenIdx) ?? -1) : -1
  if (closeIdx === -1 || closeIdx !== endIdx) return -1
  return linkOpenIdx
}

const BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE = 0
const BROKEN_REF_FAST_PATH_RESULT_NO_MATCH = -1

const BROKEN_REF_TOKEN_ONLY_FAST_PATHS = [
  {
    name: 'strong-around-link',
    match: matchStrongAroundLink,
    apply: tryFixBrokenRefStrongAroundLinkTokenOnly
  },
  {
    name: 'leading-close-then-inner-strong-before-link',
    match: matchLeadingCloseThenInnerStrong,
    apply: tryFixBrokenRefLeadingCloseThenInnerStrongBeforeLinkTokenOnly
  }
]

const applyBrokenRefTokenOnlyFastPath = (tokens, startIdx, endIdx, linkCloseMap, metrics = null, bumpMetric = null) => {
  let hasActiveSignature = false
  for (let i = 0; i < BROKEN_REF_TOKEN_ONLY_FAST_PATHS.length; i++) {
    const fastPath = BROKEN_REF_TOKEN_ONLY_FAST_PATHS[i]
    const linkOpenIdx = fastPath.match(tokens, startIdx, endIdx, linkCloseMap)
    if (linkOpenIdx === -1) continue
    hasActiveSignature = true
    if (!fastPath.apply(tokens, startIdx, endIdx, linkOpenIdx)) continue
    if (typeof bumpMetric === 'function') {
      bumpMetric(metrics, 'brokenRefFastPaths', fastPath.name)
    }
    return 1
  }
  if (!hasActiveSignature) return BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE
  return BROKEN_REF_FAST_PATH_RESULT_NO_MATCH
}

export {
  BROKEN_REF_FAST_PATH_RESULT_NO_ACTIVE_SIGNATURE,
  BROKEN_REF_FAST_PATH_RESULT_NO_MATCH,
  applyBrokenRefTokenOnlyFastPath,
  tryFixTailPatternTokenOnly,
  tryFixTailDanglingStrongCloseTokenOnly
}
