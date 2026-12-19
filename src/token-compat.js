import { Token } from './markdown-it-runtime.js'
import {
  REG_ATTRS,
  isJapaneseChar,
  isAsciiWordCode,
  codePointAtSafe,
  codePointBeforeSafe,
  isCjkBreaksRuleName,
  getRuntimeOpt,
  moveRuleAfter
} from './token-utils.js'

const lastMeaningfulIndex = (children) => {
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i]
    if (child && (child.type !== 'text' || child.content !== '')) return i
  }
  return -1
}

// attrs 5.0.1 treats a final softbreak + text as a possible block attribute
// line. In parseInline there is no closing block for that pattern to read.
// Keep inline attributes and custom delimiters under the control of attrs.
const registerInlineAttrsGuard = (md, baseOpt) => {
  if (baseOpt.mditAttrs === false) return
  const ruler = md.core.ruler
  const attrsRule = () => ruler.__rules__?.find(rule => rule.name === 'curly_attributes')
  // A later installation of attrs inserts its rule immediately before linkify.
  const anchor = attrsRule() ? 'curly_attributes' : 'linkify'
  ruler.before(anchor, 'strong_ja_guard_inline_attrs', (state) => {
    if (!state.inlineMode || state.tokens.length !== 1) return
    const inline = state.tokens[0]
    if (inline.type !== 'inline' || !inline.children) return
    const children = inline.children
    const last = children.length - 1
    if (last < 1 || children[last - 1]?.type !== 'softbreak') return
    const tail = children[last]
    // Even with custom delimiters, attrs requires a key and two delimiters.
    if (tail?.type !== 'text' || tail.content.length < 3) return
    if (!attrsRule()?.enabled || getRuntimeOpt(state, baseOpt).__strongJaIsCompatibleMode) return

    // Break only the positional match. Preserve both original token objects.
    const spacer = new Token('text', '', 0)
    children.push(spacer)
    state.__strongJaInlineAttrsSpacer = spacer
  })
  ruler.after(anchor, 'strong_ja_restore_inline_attrs', (state) => {
    const spacer = state.__strongJaInlineAttrsSpacer
    if (!spacer) return
    // Another core rule may have replaced the children or merged text.
    const children = state.tokens[0]?.children
    if (!children || spacer.type !== 'text' || spacer.content !== '') return
    if (children[children.length - 1] === spacer) {
      children.pop()
      return
    }
    const index = children.lastIndexOf(spacer)
    if (index !== -1) children.splice(index, 1)
  })
}

const getStateSource = (state) => {
  return state && typeof state.src === 'string' ? state.src : ''
}

const normalizeJapaneseAsciiNewlines = (text) => {
  let newlineIdx = text.indexOf('\n')
  if (newlineIdx === -1) return text
  let parts = null
  let segmentStart = 0
  while (newlineIdx !== -1) {
    const prevCharCode = codePointBeforeSafe(text, newlineIdx, 0)
    const nextCharCode = codePointAtSafe(text, newlineIdx + 1, 0)
    const shouldReplace = isAsciiWordCode(nextCharCode) &&
      isJapaneseChar(prevCharCode)
    if (shouldReplace) {
      if (parts === null) parts = []
      parts.push(text.slice(segmentStart, newlineIdx), ' ')
      segmentStart = newlineIdx + 1
    }
    newlineIdx = text.indexOf('\n', newlineIdx + 1)
  }
  if (parts === null) return text
  parts.push(text.slice(segmentStart))
  return parts.join('')
}

const registerTokenCompat = (md, baseOpt) => {
  const isCompatibleMode = (state) => getRuntimeOpt(state, baseOpt).__strongJaIsCompatibleMode

  const ruler = md.core.ruler
  const hasTextJoinRule = Array.isArray(ruler.__rules__) &&
    ruler.__rules__.some(rule => rule && rule.name === 'text_join')
  const anchorRule = hasTextJoinRule ? 'text_join' : 'inline'

  const findCjkBreaksRule = (enabledOnly) => {
    const rules = ruler.__rules__
    if (!Array.isArray(rules)) return null
    for (let i = rules.length - 1; i >= 0; i--) {
      const rule = rules[i]
      if (rule && (!enabledOnly || rule.enabled) && isCjkBreaksRuleName(rule.name)) return rule
    }
    return null
  }

  // The compiled chain changes on enable/disable as well as rule registration.
  let lastChain
  let cjkBreaksActive = false
  const hasActiveCjkBreaks = () => {
    const chain = ruler.getRules('')
    if (chain !== lastChain) {
      cjkBreaksActive = findCjkBreaksRule(true) !== null
      lastChain = chain
    }
    return cjkBreaksActive
  }

  if (!md.__strongJaTokenTrimTrailingRegistered) {
    md.__strongJaTokenTrimTrailingRegistered = true
    const trimInlineTrailingSpaces = (state) => {
      if (isCompatibleMode(state)) return
      if (!state || !state.tokens) return
      for (let i = 0; i < state.tokens.length; i++) {
        const token = state.tokens[i]
        if (!token || token.type !== 'inline' || !token.children || token.children.length === 0) continue
        const idx = lastMeaningfulIndex(token.children)
        if (idx < 0) continue
        const tail = token.children[idx]
        if (!tail || tail.type !== 'text' || !tail.content) continue
        const text = tail.content
        let end = text.length
        while (end > 0) {
          const code = text.charCodeAt(end - 1)
          if (code !== 0x20 && code !== 0x09) break
          end--
        }
        if (end !== text.length) tail.content = text.slice(0, end)
      }
    }
    ruler.after(anchorRule, 'strong_ja_trim_trailing_spaces', trimInlineTrailingSpaces)
  }

  if (!md.__strongJaTokenSoftbreakSpacingRegistered) {
    md.__strongJaTokenSoftbreakSpacingRegistered = true
    const normalizeSoftbreakSpacing = (state) => {
      if (isCompatibleMode(state)) return
      if (!state) return
      const src = getStateSource(state)
      if (!src || src.indexOf('\n') === -1) return
      if (!hasActiveCjkBreaks()) return
      if (!state.tokens || state.tokens.length === 0) return
      for (let i = 0; i < state.tokens.length; i++) {
        const token = state.tokens[i]
        if (!token || token.type !== 'inline' || !token.children || token.children.length === 0) continue
        const children = token.children
        let hasEmphasis = false
        let firstBreak = -1
        for (let j = 0; j < children.length; j++) {
          const child = children[j]
          if (!child) continue
          if (child.type === 'strong_open' || child.type === 'strong_close' || child.type === 'em_open' || child.type === 'em_close') {
            hasEmphasis = true
          }
          if (firstBreak === -1 &&
              (child.type === 'softbreak' ||
                (child.type === 'text' && child.content && child.content.indexOf('\n') !== -1))) {
            firstBreak = j
          }
          if (hasEmphasis && firstBreak !== -1) break
        }
        if (!hasEmphasis || firstBreak === -1) continue
        for (let j = firstBreak; j < children.length; j++) {
          const child = children[j]
          if (!child) continue
          if (child.type === 'softbreak') {
            const prevToken = children[j - 1]
            const nextToken = children[j + 1]
            if (!prevToken || !nextToken) continue
            if (prevToken.type !== 'text' || !prevToken.content) continue
            if (nextToken.type !== 'text' || !nextToken.content) continue
            const prevCharCode = codePointBeforeSafe(prevToken.content, prevToken.content.length, 0)
            const nextCharCode = codePointAtSafe(nextToken.content, 0, 0)
            const shouldReplace = isAsciiWordCode(nextCharCode) &&
              isJapaneseChar(prevCharCode)
            if (!shouldReplace) continue
            child.type = 'text'
            child.tag = ''
            child.content = ' '
            child.markup = ''
            child.info = ''
            continue
          }
          if (child.type !== 'text' || !child.content) continue
          const normalized = normalizeJapaneseAsciiNewlines(child.content)
          if (normalized !== child.content) {
            child.content = normalized
          }
        }
      }
    }
    ruler.after(anchorRule, 'strong_ja_softbreak_spacing', normalizeSoftbreakSpacing)
  }

  const restoreSoftbreaksAfterCjk = (state) => {
    if (isCompatibleMode(state)) return
    if (!state) return
    const src = getStateSource(state)
    if (!src || src.indexOf('\n') === -1 || src.indexOf('{') === -1) return
    if (!hasActiveCjkBreaks()) return
    if (!state.tokens || state.tokens.length === 0) return
    for (let i = 0; i < state.tokens.length; i++) {
      const token = state.tokens[i]
      if (!token || token.type !== 'inline' || !token.children || token.children.length === 0) continue
      const children = token.children
      let prevTextCharCode = 0
      for (let j = 0; j < children.length; j++) {
        const child = children[j]
        if (!child) continue
        if (child.type === 'text') {
          if (child.content === '') {
            if (!prevTextCharCode || !isJapaneseChar(prevTextCharCode)) continue
            const next = children[j + 1]
            if (!next || next.type !== 'text' || !next.content) continue
            const nextCharCode = codePointAtSafe(next.content, 0, 0)
            if (nextCharCode !== 0x7B) continue
            child.type = 'softbreak'
            child.tag = ''
            child.content = '\n'
            child.markup = ''
            child.info = ''
            continue
          }
          prevTextCharCode = codePointBeforeSafe(child.content, child.content.length, 0)
        }
      }
    }
  }

  if (baseOpt.mditAttrs === false && !md.__strongJaTokenRestoreRegistered) {
    const added = ruler.after(anchorRule, 'strong_ja_restore_softbreaks', restoreSoftbreaksAfterCjk)
    if (added !== false) {
      md.__strongJaTokenRestoreRegistered = true
      if (baseOpt.patchCorePush !== false && !md.__strongJaTokenPatchCorePush) {
        md.__strongJaTokenPatchCorePush = true
        const originalPush = ruler.push.bind(ruler)
        ruler.push = (name, fn, options) => {
          const res = originalPush(name, fn, options)
          if (isCjkBreaksRuleName(name)) {
            moveRuleAfter(ruler, 'strong_ja_restore_softbreaks', name)
          }
          return res
        }
      }
      const cjkRule = findCjkBreaksRule(false)
      if (cjkRule) moveRuleAfter(ruler, 'strong_ja_restore_softbreaks', cjkRule.name)
    }
  }

  if (baseOpt.mditAttrs !== false && !md.__strongJaTokenPreAttrsRegistered) {
    md.__strongJaTokenPreAttrsRegistered = true
    ruler.before('linkify', 'strong_ja_token_pre_attrs', (state) => {
      if (isCompatibleMode(state)) return
      if (!state || !state.tokens) return
      const src = getStateSource(state)
      if (!src || src.indexOf('{') === -1 || src.indexOf('}') === -1) return
      for (let i = 0; i < state.tokens.length; i++) {
        const token = state.tokens[i]
        if (!token || token.type !== 'inline' || !token.children || token.children.length === 0) continue
        const children = token.children
        const lastMeaningful = lastMeaningfulIndex(children)
        if (lastMeaningful < 0) continue
        // The inline-only guard handles this shape without a lasting placeholder.
        if (state.inlineMode && state.tokens.length === 1 && children[lastMeaningful - 1]?.type === 'softbreak') continue
        const child = children[lastMeaningful]
        if (child.type !== 'text' || !child.content) continue
        const content = child.content
        if (content.charCodeAt(0) !== 0x7B || content.charCodeAt(content.length - 1) !== 0x7D) continue
        if (REG_ATTRS.test(content)) continue
        children.splice(lastMeaningful + 1, 0, new Token('text', '', 0))
      }
    })
  }
}

export { registerTokenCompat, registerInlineAttrsGuard }
