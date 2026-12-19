import { buildLinkCloseMap } from '../token-link-utils.js'
import { buildAsteriskWrapperPrefixStats } from './guards.js'

export const ensureLinkCloseMap = (facts, tokens) => {
  if (!tokens || tokens.length === 0) return new Map()
  if (!facts) return buildLinkCloseMap(tokens, 0, tokens.length - 1)
  if (facts.linkCloseMap === undefined) {
    facts.linkCloseMap = buildLinkCloseMap(tokens, 0, tokens.length - 1)
  }
  return facts.linkCloseMap
}

export const ensureWrapperPrefixStats = (facts, tokens) => {
  if (!tokens || tokens.length === 0) return null
  if (!facts) return buildAsteriskWrapperPrefixStats(tokens)
  if (facts.wrapperPrefixStats === undefined) {
    facts.wrapperPrefixStats = buildAsteriskWrapperPrefixStats(tokens)
  }
  return facts.wrapperPrefixStats
}

export const invalidateDerivedCaches = (facts) => {
  if (!facts) return
  facts.linkCloseMap = undefined
  facts.wrapperPrefixStats = undefined
}

export const markLevelRebuildFrom = (facts, startIdx) => {
  if (!facts) return
  const from = startIdx > 0 ? startIdx : 0
  if (facts.rebuildLevelStart === undefined || from < facts.rebuildLevelStart) {
    facts.rebuildLevelStart = from
  }
}
