import { Token, cloneTextToken } from './markdown-it-runtime.js'
import {
  CHAR_ASTERISK,
  cloneMap,
  CHAR_NEWLINE,
  codePointAtSafe,
  codePointBeforeSafe,
  codePointSize,
  isJapaneseChar,
  isAsciiWordCode,
  isSoftSpaceCode,
  MODE_FLAG_COMPATIBLE,
  MODE_FLAG_AGGRESSIVE,
  MODE_FLAG_JAPANESE_PLUS,
  isEscapedMarkerAt,
  getRuntimeOpt
} from './token-utils.js'

const SCAN_DELIMS_PATCHED = Symbol.for('strongJaTokenScanDelimsPatched')
const SINGLE_STAR_LOOKAROUND_MAX = 16
const PREV_STAR_HAS_OPENER = 1
const PREV_STAR_HAS_JP_BETWEEN = 2

const isPlusQuoteWrapperOpen = (code) => {
  return code === 0x2018 || // ‘
    code === 0x201C || // “
    code === 0x301D || // 〝
    code === 0x00AB // «
}

const isPlusQuoteWrapperClose = (code) => {
  return code === 0x2019 || // ’
    code === 0x201D || // ”
    code === 0x301E || // 〞
    code === 0x301F || // 〟
    code === 0x00BB // »
}

const isBacktick = (code) => code === 0x60 // `

const isOpeningBracketLike = (code) => {
  switch (code) {
    // ASCII
    case 0x28: // (
    case 0x5B: // [
    case 0x7B: // {
    // Fullwidth/halfwidth commonly used in JP text
    case 0xFF08: // （
    case 0xFF3B: // ［
    case 0xFF5B: // ｛
    case 0xFF5F: // ｟
    case 0xFF62: // ｢
    case 0xFF1C: // ＜
    // CJK punctuation brackets/quotes
    case 0x3008: // 〈
    case 0x300A: // 《
    case 0x300C: // 「
    case 0x300E: // 『
    case 0x3010: // 【
    case 0x3014: // 〔
    case 0x3016: // 〖
    case 0x3018: // 〘
    case 0x301A: // 〚
    // Mathematical/typographic angle brackets used in docs
    case 0x27E6: // ⟦
    case 0x27E8: // ⟨
    case 0x27EA: // ⟪
    case 0x27EC: // ⟬
    case 0x27EE: // ⟮
    case 0x2985: // ⦅
    case 0x2987: // ⦇
    case 0x2989: // ⦉
    case 0x298B: // ⦋
    case 0x298D: // ⦍
    case 0x298F: // ⦏
    case 0x2991: // ⦑
    case 0x2993: // ⦓
    case 0x2995: // ⦕
    case 0x2997: // ⦗
    case 0x29D8: // ⧘
    case 0x29DA: // ⧚
    case 0x29FC: // ⧼
    // Vertical/small presentation forms found in JP publishing text
    case 0xFE35: // ︵
    case 0xFE37: // ︷
    case 0xFE39: // ︹
    case 0xFE3B: // ︻
    case 0xFE3D: // ︽
    case 0xFE3F: // ︿
    case 0xFE41: // ﹁
    case 0xFE43: // ﹃
    case 0xFE47: // ﹇
    case 0xFE59: // ﹙
    case 0xFE5B: // ﹛
    case 0xFE5D: // ﹝
      return true
    default:
      return false
  }
}

const isClosingBracketLike = (code) => {
  switch (code) {
    // ASCII
    case 0x29: // )
    case 0x5D: // ]
    case 0x7D: // }
    // Fullwidth/halfwidth commonly used in JP text
    case 0xFF09: // ）
    case 0xFF3D: // ］
    case 0xFF5D: // ｝
    case 0xFF60: // ｠
    case 0xFF63: // ｣
    case 0xFF1E: // ＞
    // CJK punctuation brackets/quotes
    case 0x3009: // 〉
    case 0x300B: // 》
    case 0x300D: // 」
    case 0x300F: // 』
    case 0x3011: // 】
    case 0x3015: // 〕
    case 0x3017: // 〗
    case 0x3019: // 〙
    case 0x301B: // 〛
    // Mathematical/typographic angle brackets used in docs
    case 0x27E7: // ⟧
    case 0x27E9: // ⟩
    case 0x27EB: // ⟫
    case 0x27ED: // ⟭
    case 0x27EF: // ⟯
    case 0x2986: // ⦆
    case 0x2988: // ⦈
    case 0x298A: // ⦊
    case 0x298C: // ⦌
    case 0x298E: // ⦎
    case 0x2990: // ⦐
    case 0x2992: // ⦒
    case 0x2994: // ⦔
    case 0x2996: // ⦖
    case 0x2998: // ⦘
    case 0x29D9: // ⧙
    case 0x29DB: // ⧛
    case 0x29FD: // ⧽
    // Vertical/small presentation forms found in JP publishing text
    case 0xFE36: // ︶
    case 0xFE38: // ︸
    case 0xFE3A: // ︺
    case 0xFE3C: // ︼
    case 0xFE3E: // ︾
    case 0xFE40: // ﹀
    case 0xFE42: // ﹂
    case 0xFE44: // ﹄
    case 0xFE48: // ﹈
    case 0xFE5A: // ﹚
    case 0xFE5C: // ﹜
    case 0xFE5E: // ﹞
      return true
    default:
      return false
  }
}

const isWrapperOpenLike = (code) => {
  return isOpeningBracketLike(code) || isPlusQuoteWrapperOpen(code) || isBacktick(code)
}

const isWrapperCloseLike = (code) => {
  return isClosingBracketLike(code) || isPlusQuoteWrapperClose(code) || isBacktick(code)
}

const findLinkOpen = (tokens, closeIdx) => {
  let depth = 1
  for (let i = closeIdx - 1; i >= 0; i--) {
    const type = tokens[i]?.type
    if (type === 'link_close') depth++
    if (type === 'link_open' && --depth === 0) return i
  }
  return -1
}

const rebuildInlineLevelsFrom = (tokens, startIdx = 0) => {
  if (!tokens || tokens.length === 0) return
  const from = startIdx > 0 ? startIdx : 0
  if (from >= tokens.length) return
  // markdown-it assigns matching open/close tokens the same level.
  // A preceding close already carries the depth of the following sibling.
  const prev = from > 0 ? tokens[from - 1] : null
  let level = prev ? prev.level + (prev.nesting > 0 ? 1 : 0) : 0
  for (let i = from; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    if (t.nesting < 0) level--
    t.level = level
    if (t.nesting > 0) level++
  }
}

const rebuildInlineLevels = tokens => rebuildInlineLevelsFrom(tokens, 0)

const nextNonEmptyIndex = (tokens, startIdx) => {
  for (let i = startIdx; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    if (t.type !== 'text') return i
    if (t.content) return i
  }
  return -1
}

const isBlankBoundary = (code) => code === 0 || isSoftSpaceCode(code) || code === CHAR_NEWLINE

const isAsciiGuardOpenWrapper = (code) => {
  return code === 0x22 || // "
    code === 0x27 || // '
    code === 0x28 || // (
    code === 0x5B || // [
    code === 0x7B || // {
    code === 0x3C || // <
    code === 0x60 // `
}

const isAsciiGuardCloseWrapper = (code) => {
  return code === 0x22 || // "
    code === 0x27 || // '
    code === 0x29 || // )
    code === 0x5D || // ]
    code === 0x7D || // }
    code === 0x3E || // >
    code === 0x60 // `
}

// A lookup only passes soft spaces and at most two ASCII wrappers. The
// first other character ends the search, including either half of a pair.
const canRelaxSoftSpace = (src, start, step, max, guardAscii) => {
  let wrappers = 0
  for (let i = start; i >= 0 && i < max; i += step) {
    const code = src.charCodeAt(i)
    if (code === CHAR_NEWLINE) break
    if (isSoftSpaceCode(code)) continue
    if (wrappers === 0 && code === CHAR_ASTERISK) return false
    if (!guardAscii) return true
    if (wrappers < 2 && (step > 0 ? isAsciiGuardOpenWrapper(code) : isAsciiGuardCloseWrapper(code))) {
      wrappers++
      continue
    }
    return !isAsciiWordCode(code)
  }
  // A wrapper alone is a neighbor, even when no ASCII word follows it.
  return wrappers > 0
}

// Track only actual delimiter runs, in the current markdown-it scope. A
// link label has its own list and code spans and escapes create no runs.
// Once both boundaries of a space-separated span are known, undo only
// our extra closing direction before markdown-it balances the pairs.
const spaceOpeners = new WeakMap()
const preserveSpaceBoundedSpan = (state, start, end, base) => {
  const list = state.delimiters
  if (!list || state.pos !== start) return false
  if (base.can_open && start > 0 && isSoftSpaceCode(state.src.charCodeAt(start - 1))) {
    let stack = spaceOpeners.get(list)
    if (!stack) spaceOpeners.set(list, stack = [])
    stack.push({ index: list.length, count: base.length })
    return false
  }
  if (!base.can_close) return false
  const stack = spaceOpeners.get(list)
  const open = stack?.at(-1)
  if (!open || open.count !== base.length) return false
  stack.pop()
  // An inner closer may touch Japanese punctuation, prose or a line break.
  // At the end of the scope there is no outer closer left to protect.
  if (end >= state.posMax) return false
  // A two-way closer can also start a new word. Only protect that
  // ambiguous case immediately inside a definite outer opener.
  if (base.can_open) {
    const parent = list[open.index - 1]
    if (!parent?.open || parent.close) return false
  }
  for (let i = open.index; i < open.index + open.count; i++) {
    const delimiter = list[i]
    if (delimiter?.marker !== CHAR_ASTERISK || delimiter.length !== open.count || !delimiter.open) return false
  }
  for (let i = open.index; i < open.index + open.count; i++) list[i].close = false
  // Only bypass the relaxation of an actual trailing space. For other
  // neighbors keep Japanese quote and sentence-boundary handling active.
  return isSoftSpaceCode(state.src.charCodeAt(end))
}

const isMarkdownStructuralOpenWrapper = (code) => {
  return code === 0x28 || // (
    code === 0x5B || // [
    code === 0x7B // {
}

const isExtraSingleStarClosePunct = (code) => {
  return code === 0x3F || // ?
    code === 0x203C || // ‼
    code === 0x2047 || // ⁇
    code === 0x2048 || // ⁈
    code === 0x2049 // ⁉
}

const isSentenceBoundaryStop = (code) => {
  return code === 0x3002 || // 。
    code === 0xFF01 || // ！
    code === 0xFF1F || // ？
    code === 0x2E || // .
    code === 0x21 || // !
    isExtraSingleStarClosePunct(code)
}

const hasJapaneseBeforeClosingWrapper = (src, end) => {
  // Count the gap in UTF-16 units. If the last position is a low surrogate,
  // decode its whole character, just as for a directly adjacent neighbor.
  const min = Math.max(0, end - SINGLE_STAR_LOOKAROUND_MAX)
  while (end > min && isSoftSpaceCode(src.charCodeAt(end - 1))) end--
  return end > min && isJapaneseChar(codePointBeforeSafe(src, end))
}

const scanPrevSingleStarContextFlags = (src, start) => {
  let hasJapaneseBetween = false
  for (let i = start; i > 0;) {
    const code = codePointBeforeSafe(src, i)
    i -= codePointSize(code)
    if (code === CHAR_NEWLINE) break
    if (isSentenceBoundaryStop(code) && i < start - 1) break
    if (code !== CHAR_ASTERISK) {
      if (!hasJapaneseBetween && isJapaneseChar(code)) hasJapaneseBetween = true
      continue
    }
    if (isEscapedMarkerAt(src, i)) continue
    if (src.charCodeAt(i - 1) === CHAR_ASTERISK || src.charCodeAt(i + 1) === CHAR_ASTERISK) continue
    return hasJapaneseBetween ? PREV_STAR_HAS_OPENER | PREV_STAR_HAS_JP_BETWEEN : PREV_STAR_HAS_OPENER
  }
  return 0
}

const ensurePrevStarFlags = (src, start, prevStarFlags) => {
  if (prevStarFlags >= 0) return prevStarFlags
  return scanPrevSingleStarContextFlags(src, start)
}

// Both emphasis moves below use disjoint spans. Buffer the gaps once and
// report the output index even when an earlier split added a text token.
const beginEmphasisEdit = (tokens, edit, from, end, onChangeStart) => {
  edit ??= { start: from, end: from, output: [] }
  for (let i = edit.end; i < from; i++) edit.output.push(tokens[i])
  if (onChangeStart) onChangeStart(edit.start + edit.output.length)
  edit.end = end
  return edit
}

// Only the contiguous **left*middle*right** shape justifies moving the
// inner pair. A nested span elsewhere does not explain a later literal **.
const fixTrailingStrong = (tokens, onChangeStart = null) => {
  let edit
  for (let i = 6; i < tokens.length; i++) {
    const token = tokens[i]
    if (token?.type !== 'text' || !token.content || tokens[i - 1]?.type !== 'em_close') continue
    const starIdx = token.content.indexOf('**')
    if (starIdx <= 0 || /\s/.test(token.content[starIdx - 1]) || token.content[starIdx + 2] === '*') continue
    const outer = tokens[i - 6]
    const inner = tokens[i - 5]
    const innerClose = tokens[i - 3]
    const close = tokens[i - 1]
    if (outer?.type !== 'em_open' || inner?.type !== 'em_open' ||
        tokens[i - 4]?.type !== 'text' || innerClose?.type !== 'em_close' ||
        tokens[i - 2]?.type !== 'text' || outer.markup !== '*' ||
        inner.markup !== '*' || innerClose.markup !== '*' || close.markup !== '*') continue

    edit = beginEmphasisEdit(tokens, edit, i - 6, i + 1, onChangeStart)
    outer.type = 'strong_open'
    outer.tag = 'strong'
    outer.markup = '**'
    close.type = 'strong_close'
    close.tag = 'strong'
    close.markup = '**'
    close.map = cloneMap(token.map) || close.map
    const after = token.content.slice(starIdx + 2)
    token.content = token.content.slice(0, starIdx)
    edit.output.push(outer, tokens[i - 4], inner, tokens[i - 2], innerClose, token, close)
    if (after) edit.output.push(cloneTextToken(token, after))
    // The next seven-token match can only start after this closing strong.
    i += 6
  }
  if (!edit) return false
  writeExpandedRange(tokens, edit.start, edit.end, edit.output)
  return true
}

// Empty text tokens don't interrupt the pattern, but must survive the rewrite.
const wrapperAfterText = (tokens, from, type) => {
  const text = nextNonEmptyIndex(tokens, from)
  if (text === -1 || tokens[text].type !== 'text') return -1
  const wrapper = nextNonEmptyIndex(tokens, text + 1)
  return wrapper !== -1 && tokens[wrapper].type === type ? wrapper : -1
}

function fixEmOuterStrongSequence(tokens, onChangeStart = null) {
  let removed = 0
  let pending = 0
  let i = 0
  while (i < tokens.length) {
    const outerOpen = nextNonEmptyIndex(tokens, i)
    if (outerOpen === -1) break
    i = outerOpen + 1
    const outer = tokens[outerOpen]
    if (outer.type !== 'em_open') continue
    const innerOpen = nextNonEmptyIndex(tokens, i)
    if (innerOpen === -1 || tokens[innerOpen].type !== 'em_open') continue

    const innerClose = wrapperAfterText(tokens, innerOpen + 1, 'em_close')
    if (innerClose === -1) continue
    const outerClose = wrapperAfterText(tokens, innerClose + 1, 'em_close')
    if (outerClose === -1) continue
    const strongStart = wrapperAfterText(tokens, outerClose + 1, 'strong_open')
    if (strongStart === -1 || outer.markup !== '*' || tokens[innerOpen].markup !== '*' ||
        tokens[innerClose].markup !== '*' || tokens[outerClose].markup !== '*' ||
        tokens[strongStart].markup !== '**') continue

    if (onChangeStart) onChangeStart(outerOpen - removed)
    outer.type = 'strong_open'
    outer.tag = 'strong'
    outer.markup = '**'
    outer.nesting = 1

    const emOpen = tokens[innerOpen]
    const emClose = tokens[innerClose]
    const strongClose = tokens[outerClose]
    strongClose.type = 'strong_close'
    strongClose.tag = 'strong'
    strongClose.markup = '**'
    strongClose.map = cloneMap(tokens[strongStart].map) || strongClose.map

    // Each match removes one slot. Close the preceding gap before this
    // opener, keeping unvisited token indexes intact until the next match.
    if (removed) tokens.copyWithin(pending - removed, pending, innerOpen)
    pending = innerOpen + 1
    removed++
    tokens[innerClose] = emOpen
    tokens[outerClose] = emClose
    tokens[strongStart] = strongClose
    i = strongStart + 1
  }
  if (!removed) return false
  tokens.copyWithin(pending - removed, pending)
  tokens.length -= removed
  return true
}

// Check both the new span and the span being unwrapped before touching either.
// Levels may be stale after earlier repairs, so match the live wrapper pairs.
const isClosedLinkSpan = (tokens, from, to) => {
  const stack = []
  for (let i = from; i < to; i++) {
    const t = tokens[i]
    if (!t || t.type === 'softbreak' || t.type === 'hardbreak' || t.type === 'html_inline' ||
        t.type === 'link_open' || t.type === 'link_close' || t.content?.includes('\n')) return false
    if (t.nesting > 0) stack.push(t)
    if (t.nesting < 0) {
      const open = stack.pop()
      if (!open || open.tag !== t.tag || !open.type.endsWith('_open') ||
          open.type.slice(0, -5) + '_close' !== t.type) return false
    }
  }
  return stack.length === 0
}

const matchEmWithLeadingStar = (tokens, rangeStart, closeIdx, isWhiteSpace) => {
  // A preceding em_close means the span is nested. Never search before the link.
  let openIdx = closeIdx - 1
  for (; openIdx >= rangeStart; openIdx--) {
    const type = tokens[openIdx]?.type
    if (type === 'em_close') return false
    if (type === 'em_open') break
  }
  if (openIdx < rangeStart || tokens[openIdx].markup !== '*' || tokens[closeIdx].markup !== '*') return false

  for (let i = openIdx - 1; i >= rangeStart; i--) {
    const t = tokens[i]
    if (!t || t.type !== 'text' || !t.content) continue
    const pos = t.content.lastIndexOf('*')
    if (pos <= 0) continue
    const prevCode = t.content.charCodeAt(pos - 1)
    const nextCode = pos + 1 < t.content.length ? t.content.charCodeAt(pos + 1) : 0
    if (!isWhiteSpace(prevCode)) continue
    if (!nextCode || isWhiteSpace(nextCode) || nextCode === CHAR_ASTERISK) continue
    if (t.content.includes('\n', pos + 1) || !isClosedLinkSpan(tokens, i + 1, openIdx) ||
        !isClosedLinkSpan(tokens, openIdx + 1, closeIdx)) return false
    return { starTokenIdx: i, starPos: pos, openIdx }
  }
  return false
}

// Both promotion and link repair keep or grow the range [start, end).
// Move the untouched suffix once and preserve the original children array.
const writeExpandedRange = (tokens, start, end, output) => {
  const growth = start + output.length - end
  if (growth > 0) {
    const length = tokens.length
    tokens.length = length + growth
    if (end < length) tokens.copyWithin(end + growth, end, length)
  }
  for (let i = 0; i < output.length; i++) tokens[start + i] = output[i]
}

const appendShiftedEm = (tokens, match, closeIdx, output) => {
  const { starTokenIdx, starPos, openIdx } = match
  const starToken = tokens[starTokenIdx]
  const afterToken = cloneTextToken(starToken, starToken.content.slice(starPos + 1))
  const openToken = tokens[openIdx]
  const closeToken = tokens[closeIdx]
  const tailMap = closeToken.map
  // Keep any attributes on the opening token. Rebase the pair on the moved markers.
  closeToken.map = cloneMap(openToken.map) || closeToken.map
  openToken.map = cloneMap(starToken.map) || openToken.map
  starToken.content = starToken.content.slice(0, starPos)
  output.push(starToken, openToken, afterToken)
  for (let i = starTokenIdx + 1; i < openIdx; i++) output.push(tokens[i])
  output.push(closeToken)
  for (let i = openIdx + 1; i < closeIdx; i++) output.push(tokens[i])

  const previous = output[output.length - 1]
  if (previous?.type === 'text') {
    previous.content += '*'
  } else {
    const tail = new Token('text', '', 0)
    tail.content = '*'
    tail.map = cloneMap(tailMap)
    output.push(tail)
  }
}

const fixLeadingAsteriskEm = (tokens, isWhiteSpace, onChangeStart = null) => {
  if (typeof isWhiteSpace !== 'function') return false
  let edit
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t || t.type !== 'em_close') continue
    const linkCloseIdx = nextNonEmptyIndex(tokens, i + 1)
    if (linkCloseIdx === -1 || tokens[linkCloseIdx].type !== 'link_close') continue
    const linkOpenIdx = findLinkOpen(tokens, linkCloseIdx)
    if (linkOpenIdx === -1) continue
    const match = matchEmWithLeadingStar(tokens, linkOpenIdx + 1, i, isWhiteSpace)
    // A match cannot cross an earlier link boundary. Read at the original
    // indices and buffer only the interval between the first and last edit.
    if (!match || (edit && match.starTokenIdx < edit.end)) continue
    edit = beginEmphasisEdit(tokens, edit, match.starTokenIdx, i + 1, onChangeStart)
    appendShiftedEm(tokens, match, i, edit.output)
    i = linkCloseIdx
  }
  if (!edit) return false
  writeExpandedRange(tokens, edit.start, edit.end, edit.output)
  return true
}

const patchScanDelims = (md) => {
  if (!md || !md.inline || !md.inline.State || !md.inline.State.prototype) return
  const proto = md.inline.State.prototype
  if (proto[SCAN_DELIMS_PATCHED] === true) {
    return
  }
  const original = proto.scanDelims
  if (typeof original !== 'function') return

  proto.scanDelims = function strongJaTokenScanDelims(start, canSplitWord) {
    const src = this.src
    const marker = src.charCodeAt(start)
    if (marker !== CHAR_ASTERISK) {
      return original.call(this, start, canSplitWord)
    }

    const baseOpt = this.md ? this.md.__strongJaTokenOpt : null
    // The prototype is shared, but an env override belongs to an installed parser.
    if (!baseOpt) return original.call(this, start, canSplitWord)
    const opt = getRuntimeOpt(this, baseOpt)
    const modeFlags = opt.__strongJaModeFlags
    const base = original.call(this, start, canSplitWord)
    if (modeFlags & MODE_FLAG_COMPATIBLE) return base
    const plusMode = (modeFlags & MODE_FLAG_JAPANESE_PLUS) !== 0
    const aggressiveMode = (modeFlags & MODE_FLAG_AGGRESSIVE) !== 0
    const count = base?.length || 1
    const checkDirection = !aggressiveMode && count === 1
    const bothAllowed = base?.can_open && base.can_close

    const max = this.posMax
    const pos = start + count
    if (preserveSpaceBoundedSpan(this, start, pos, base)) return base
    if (bothAllowed && !checkDirection) return base
    const lastChar = codePointBeforeSafe(src, start, 0x20)
    const nextChar = pos < max ? codePointAtSafe(src, pos, 0x20) : 0x20
    // Only wrappers and certain punctuation can force a single star to one side.
    const rightIsOpenWrapper = checkDirection && isWrapperOpenLike(nextChar)
    const leftIsCloseWrapper = checkDirection && isWrapperCloseLike(lastChar)
    const leftIsExtraClosePunct = checkDirection && isExtraSingleStarClosePunct(lastChar)
    if (bothAllowed && !rightIsOpenWrapper && !leftIsCloseWrapper && !leftIsExtraClosePunct) return base

    let prevStarFlags = -1

    let leftJapanese = false
    let rightJapanese = false
    if (!aggressiveMode) {
      leftJapanese = isJapaneseChar(lastChar)
      rightJapanese = isJapaneseChar(nextChar)
      let hasJapaneseContext = leftJapanese || rightJapanese
      if (!hasJapaneseContext && leftIsCloseWrapper) {
        hasJapaneseContext = hasJapaneseBeforeClosingWrapper(src, start - 1)
      }
      if (!hasJapaneseContext && leftIsExtraClosePunct) {
        prevStarFlags = ensurePrevStarFlags(src, start, prevStarFlags)
        hasJapaneseContext = (prevStarFlags & PREV_STAR_HAS_JP_BETWEEN) !== 0
      }
      if (!hasJapaneseContext) return base
    }
    const isWhiteSpace = this.md && this.md.utils && this.md.utils.isWhiteSpace
    if (typeof isWhiteSpace !== 'function') return base

    // 1) Normalize soft-space neighborhood around the current delimiter run.
    let isLastWhiteSpace = isWhiteSpace(lastChar)
    let isNextWhiteSpace = isWhiteSpace(nextChar)
    if (isLastWhiteSpace && isSoftSpaceCode(lastChar) &&
        canRelaxSoftSpace(src, start - 2, -1, max, plusMode)) {
      isLastWhiteSpace = false
    }
    if (isNextWhiteSpace && isSoftSpaceCode(nextChar) &&
        canRelaxSoftSpace(src, pos + 1, 1, max, plusMode)) {
      isNextWhiteSpace = false
    }

    // 2) Compute markdown-it compatible flanking sides from normalized whitespace.
    const left_flanking = !isNextWhiteSpace
    const right_flanking = !isLastWhiteSpace
    const can_open = left_flanking && (canSplitWord || !right_flanking)
    const can_close = right_flanking && (canSplitWord || !left_flanking)

    const forbidClose = isOpeningBracketLike(lastChar)
    const forbidOpen = isClosingBracketLike(nextChar)
    let relaxedOpen = forbidOpen ? false : can_open
    let relaxedClose = forbidClose ? false : can_close
    if (checkDirection) {
      // Keep local directionality to avoid degrading markdown-it-valid runs,
      // e.g. `[。*a**](u)` where the first `*` should remain opener-only.
      const rightIsBoundary = forbidOpen || rightIsOpenWrapper || isBlankBoundary(nextChar)
      const leftIsBoundary = forbidClose || leftIsCloseWrapper || isBlankBoundary(lastChar)
      // The relaxed close flag matters only when markdown-it disallows closing.
      if (leftJapanese && !rightJapanese && !rightIsBoundary && !base?.can_close) {
        prevStarFlags = ensurePrevStarFlags(src, start, prevStarFlags)
        if ((prevStarFlags & PREV_STAR_HAS_OPENER) === 0) {
          relaxedClose = false
        }
      } else if (!leftJapanese && rightJapanese && !leftIsBoundary) {
        relaxedOpen = false
      }
      const canCheckForceOpen =
        leftJapanese && rightIsOpenWrapper && !isMarkdownStructuralOpenWrapper(nextChar)
      const canCheckForceClose =
        (leftIsCloseWrapper && rightJapanese) ||
        ((leftIsCloseWrapper || leftIsExtraClosePunct) && !rightJapanese && !rightIsBoundary)
      if (canCheckForceOpen || canCheckForceClose) {
        prevStarFlags = ensurePrevStarFlags(src, start, prevStarFlags)
        const hasPrevJapaneseOpener = (prevStarFlags & PREV_STAR_HAS_OPENER) !== 0
        const hasJapaneseSincePrevStar = (prevStarFlags & PREV_STAR_HAS_JP_BETWEEN) !== 0
        if (canCheckForceOpen && !hasPrevJapaneseOpener) {
          return { can_open: true, can_close: false, length: count }
        }
        // Punctuation alone needs Japanese text after the previous star.
        if (canCheckForceClose && hasPrevJapaneseOpener &&
            (leftIsCloseWrapper || hasJapaneseSincePrevStar)) {
          return { can_open: false, can_close: true, length: count }
        }
      }
    }
    return {
      can_open: base?.can_open || relaxedOpen,
      can_close: base?.can_close || relaxedClose,
      length: count
    }
  }
  proto[SCAN_DELIMS_PATCHED] = true
}

export {
  rebuildInlineLevels,
  rebuildInlineLevelsFrom,
  writeExpandedRange,
  fixTrailingStrong,
  fixEmOuterStrongSequence,
  fixLeadingAsteriskEm,
  patchScanDelims
}
