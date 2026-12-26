import assert from 'assert'
import { pathToFileURL } from 'url'
import MarkdownIt from 'markdown-it'
import mditStrongJa from '../index.js'
import { buildLinkCloseMap } from '../src/token-link-utils.js'
import { rebuildInlineLevelsFrom } from '../src/token-core.js'
import { buildAsteriskWrapperPrefixStats } from '../src/token-postprocess/guards.js'
import { runBrokenRefRepairs } from '../src/token-postprocess/broken-ref.js'

const BROKEN_REF_HELPER_INPUT = '**[a**a**[x*](u)*a**\n\n[ref]: u'

const getFirstInlineChildren = (markdown) => {
  const md = new MarkdownIt().use(mditStrongJa, { mode: 'aggressive', postprocess: false })
  const tokens = md.parse(markdown, {})
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token && token.type === 'inline' && token.children) {
      return token.children
    }
  }
  throw new Error('inline token not found')
}

const summarizeTokens = (tokens) => {
  return tokens.map((token) => {
    return {
      type: token.type,
      tag: token.tag,
      nesting: token.nesting,
      content: token.content,
      markup: token.markup,
      attrs: token.attrs ? token.attrs.map((pair) => pair.slice()) : null
    }
  })
}

const summarizeBrokenRefSignals = (tokens) => {
  let hasBracketText = false
  let hasEmphasis = false
  let hasLinkClose = false
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue
    if (!hasBracketText && token.type === 'text' && token.content) {
      if (token.content.indexOf('[') !== -1 || token.content.indexOf(']') !== -1) {
        hasBracketText = true
      }
    }
    if (!hasEmphasis && (token.type === 'strong_open' || token.type === 'strong_close' || token.type === 'em_open' || token.type === 'em_close')) {
      if (token.markup === '*' || token.markup === '**') {
        hasEmphasis = true
      }
    }
    if (!hasLinkClose && token.type === 'link_close') {
      hasLinkClose = true
    }
    if (hasBracketText && hasEmphasis && hasLinkClose) break
  }
  return { hasBracketText, hasEmphasis, hasLinkClose }
}

const createBrokenRefFacts = () => {
  return {
    linkCloseMap: undefined,
    wrapperPrefixStats: undefined,
    rebuildLevelStart: undefined
  }
}

const createBrokenRefHooks = () => {
  return {
    ensureLinkCloseMap: (facts, tokens) => {
      if (facts.linkCloseMap === undefined) {
        facts.linkCloseMap = buildLinkCloseMap(tokens, 0, tokens.length - 1)
      }
      return facts.linkCloseMap
    },
    ensureWrapperPrefixStats: (facts, tokens) => {
      if (facts.wrapperPrefixStats === undefined) {
        facts.wrapperPrefixStats = buildAsteriskWrapperPrefixStats(tokens)
      }
      return facts.wrapperPrefixStats
    },
    invalidateDerivedCaches: (facts) => {
      facts.linkCloseMap = undefined
      facts.wrapperPrefixStats = undefined
    },
    markLevelRebuildFrom: (facts, startIdx) => {
      if (facts.rebuildLevelStart === undefined || startIdx < facts.rebuildLevelStart) {
        facts.rebuildLevelStart = startIdx
      }
    }
  }
}

export const runBrokenRefHelperTests = () => {
  let allPass = true
  const runCase = (name, fn) => {
    try {
      fn()
    } catch (err) {
      console.log(`Test [broken-ref helper, ${name}] >>>`)
      console.log(err)
      allPass = false
    }
  }

  runCase('fallback path matches orchestrator-style hooks', () => {
    const fallbackChildren = getFirstInlineChildren(BROKEN_REF_HELPER_INPUT)
    const hookedChildren = getFirstInlineChildren(BROKEN_REF_HELPER_INPUT)
    const fallbackMetrics = {}
    const hookedMetrics = {}
    const fallbackScanState = {}
    const hookedScanState = {}
    const hookedFacts = createBrokenRefFacts()
    const hookedResult = runBrokenRefRepairs(
      hookedChildren,
      hookedScanState,
      hookedMetrics,
      hookedFacts,
      createBrokenRefHooks()
    )
    const fallbackResult = runBrokenRefRepairs(
      fallbackChildren,
      fallbackScanState,
      fallbackMetrics
    )

    assert.strictEqual(fallbackResult.changed, true)
    assert.strictEqual(fallbackResult.changed, hookedResult.changed)
    assert.strictEqual(fallbackResult.hasBracketText, hookedResult.hasBracketText)
    assert.strictEqual(fallbackResult.hasEmphasis, hookedResult.hasEmphasis)
    assert.strictEqual(fallbackResult.hasLinkClose, hookedResult.hasLinkClose)
    assert.ok((fallbackMetrics.brokenRefFlow && fallbackMetrics.brokenRefFlow.repaired) > 0)
    assert.ok((hookedMetrics.brokenRefFlow && hookedMetrics.brokenRefFlow.repaired) > 0)

    if (hookedFacts.rebuildLevelStart !== undefined) {
      rebuildInlineLevelsFrom(hookedChildren, hookedFacts.rebuildLevelStart)
    }

    const fallbackSignals = summarizeBrokenRefSignals(fallbackChildren)
    const hookedSignals = summarizeBrokenRefSignals(hookedChildren)
    assert.deepStrictEqual(
      {
        hasBracketText: fallbackResult.hasBracketText,
        hasEmphasis: fallbackResult.hasEmphasis,
        hasLinkClose: fallbackResult.hasLinkClose
      },
      fallbackSignals
    )
    assert.deepStrictEqual(
      {
        hasBracketText: hookedResult.hasBracketText,
        hasEmphasis: hookedResult.hasEmphasis,
        hasLinkClose: hookedResult.hasLinkClose
      },
      hookedSignals
    )
    assert.deepStrictEqual(summarizeTokens(fallbackChildren), summarizeTokens(hookedChildren))
  })

  runCase('literal runs and ambiguous wrappers never trigger a rewrite', () => {
    const text = content => ({ type: 'text', content })
    const link = [{ type: 'link_open' }, text('例'), { type: 'link_close' }]
    const open = { type: 'strong_open', markup: '**' }
    const close = { type: 'strong_close', markup: '**' }
    const em = { type: 'em_open', markup: '*' }
    const end = { type: 'em_close', markup: '*' }
    const head = text('[**例**文**')
    for (const [tokens, reason, prefixReads] of [
      [[head, ...link], 'skip-no-active-signature', 0],
      [[head, open, close, ...link], 'skip-guard', 0],
      [[head, close, open, { type: 'code_inline' }, ...link, close], 'skip-guard', 0],
      [[head, close, open, { type: 'em_open', markup: '_' }, ...link, close], 'skip-guard', 0],
      [[open, head, close, em, ...link, end], 'skip-guard', 1]
    ]) {
      const before = summarizeTokens(tokens)
      const metrics = {}
      let reads = 0
      const hooks = {
        ensureWrapperPrefixStats () {
          reads++
          // An incomplete cache must fall back to the actual enclosing depth.
          return { strongDepth: [], emDepth: [] }
        }
      }
      const result = runBrokenRefRepairs(tokens, {}, metrics, {}, hooks)
      assert.strictEqual(result.changed, false)
      assert.strictEqual(metrics.brokenRefFlow[reason], 1)
      assert.strictEqual(metrics.brokenRefCandidateFlow['fastpath-dispatch'], undefined)
      assert.strictEqual(reads, prefixReads)
      assert.deepStrictEqual(summarizeTokens(tokens), before)
    }
  })

  runCase('later passes skip the prefix and report the final state without hooks', () => {
    const input = '**[a**a**[x*](u)*a** '.repeat(3) + '\n\n[ref]: u'
    const children = getFirstInlineChildren(input)
    let reads = 0
    children.unshift({ type: 'text', get content () {
      reads++
      return '先頭の本文'
    } })
    const result = runBrokenRefRepairs(children, {})
    assert.strictEqual(reads, 1)
    assert.deepStrictEqual(result, { changed: true, ...summarizeBrokenRefSignals(children) })
  })

  runCase('only actual repair passes contribute to the metrics', () => {
    const md = new MarkdownIt().use(mditStrongJa, { mode: 'aggressive' })
    const metrics = {}
    const input = '**[a**a**[x*](u)*a** '.repeat(3) + '\n\n[ref]: u'
    const expected = '**[a<strong>a</strong><a href="u">x*</a>*a**'
    assert.strictEqual(md.render(input, { __strongJaPostprocessMetrics: metrics }),
      '<p>' + [expected, expected, expected].join(' ') + '</p>\n')
    assert.deepStrictEqual({ ...metrics.brokenRefPasses }, { budgeted: 3, executed: 3, repaired: 3 })
    assert.strictEqual(metrics.brokenRefCandidateFlow['guard-passed'], 3)
    assert.strictEqual(metrics.brokenRefFastPaths['strong-around-link'], 3)
  })

  if (allPass) {
    console.log('Passed broken-ref helper tests.')
  }
  return allPass
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!runBrokenRefHelperTests()) {
    process.exitCode = 1
  }
}
