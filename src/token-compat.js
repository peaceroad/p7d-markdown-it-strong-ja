import { Token } from './markdown-it-runtime.js'
import {
  isJapaneseChar,
  codePointBeforeSafe,
  isCjkBreaksRuleName,
  getRuntimeOpt,
  moveRuleAfter
} from './token-utils.js'

// attrs 5.0.1 treats a final softbreak + text as a possible block attribute
// line. In parseInline there is no closing block for that pattern to read.
// Keep inline attributes and custom delimiters under the control of attrs.
const registerAttrsGuards = (md, baseOpt) => {
  if (baseOpt.mditAttrs === false) return
  const ruler = md.core.ruler
  const attrsRule = () => ruler.__rules__?.find(rule => rule.name === 'curly_attributes')
  // A later installation of attrs inserts its rule immediately before linkify.
  const anchor = attrsRule() ? 'curly_attributes' : 'linkify'
  const enabled = state => attrsRule()?.enabled && !getRuntimeOpt(state, baseOpt).__strongJaIsCompatibleMode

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
    if (!enabled(state)) return
    const spacer = new Token('text', '', 0)
    children.push(spacer)
    state.__strongJaAttrsSpacer = { inline, spacer }
  })
  ruler.after(anchor, 'strong_ja_restore_inline_attrs', (state) => {
    const pending = state.__strongJaAttrsSpacer
    if (!pending) return
    // Another rule may have replaced or modified the children.
    const { inline, spacer } = pending
    const children = inline.children
    if (!children || spacer.type !== 'text' || spacer.content !== '') return
    const index = children.lastIndexOf(spacer)
    if (index !== -1) children.splice(index, 1)
  })
}

const registerTokenCompat = (md, baseOpt) => {
  if (baseOpt.mditAttrs !== false) return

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

  // Remember the actual break before CJK can turn it into empty text.
  // Empty text from emphasis or a different plugin is never a break.
  const rememberSoftbreaks = state => {
    const src = typeof state?.src === 'string' ? state.src : ''
    if (!src.includes('\n') || !src.includes('{') || !hasActiveCjkBreaks()) return
    if (getRuntimeOpt(state, baseOpt).__strongJaIsCompatibleMode) return
    for (const token of state.tokens) {
      if (token.type !== 'inline' || !token.children) continue
      const children = token.children
      let prevText = ''
      for (let j = 0; j < children.length; j++) {
        const child = children[j]
        if (child?.type === 'text' && child.content) prevText = child.content
        if (child?.type !== 'softbreak' || !prevText) continue
        const next = children[j + 1]
        if (next?.type !== 'text' || !next.content.startsWith('{')) continue
        if (!isJapaneseChar(codePointBeforeSafe(prevText, prevText.length, 0))) continue
        const pending = state.__strongJaSoftbreaks ??= []
        pending.push({ child, tag: child.tag, content: child.content })
      }
    }
  }
  const restoreSoftbreaks = state => {
    if (!state.__strongJaSoftbreaks) return
    for (const { child, tag, content } of state.__strongJaSoftbreaks) {
      if (child.type !== 'text' || child.content !== '') continue
      child.type = 'softbreak'
      child.tag = tag
      child.content = content
    }
  }

  const cjkRule = findCjkBreaksRule(false)
  const restore = 'strong_ja_restore_softbreaks'
  ruler.after(cjkRule?.name || anchorRule, restore, restoreSoftbreaks)
  ruler.before(cjkRule?.name || restore, 'strong_ja_remember_softbreaks', rememberSoftbreaks)
  if (baseOpt.patchCorePush === false) return
  const originalPush = ruler.push.bind(ruler)
  ruler.push = (name, fn, options) => {
    const res = originalPush(name, fn, options)
    if (isCjkBreaksRuleName(name)) moveRuleAfter(ruler, restore, name)
    return res
  }
}

export { registerTokenCompat, registerAttrsGuards }
