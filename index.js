import { ensureCoreRuleOrder, deriveOptionInfo } from './src/token-utils.js'
import { patchScanDelims } from './src/token-core.js'
import { registerTokenCompat, registerInlineAttrsGuard } from './src/token-compat.js'
import { registerTokenPostprocess } from './src/token-postprocess.js'

const DEFAULT_OPTION = {
  mditAttrs: true, // assume markdown-it-attrs integration by default
  mode: 'japanese', // 'japanese'(->japanese-boundary-guard) | 'japanese-boundary' | 'japanese-boundary-guard' | 'aggressive' | 'compatible'
  coreRulesBeforePostprocess: [], // e.g. ['cjk_breaks'] to keep rules ahead of postprocess
  postprocess: true, // repair emphasis in parsed inline tokens
  patchCorePush: true // keep restore-softbreaks after late cjk_breaks
}

const mditStrongJa = (md, option) => {
  if (md.__strongJaTokenInstalled) {
    return md
  }
  if (option && typeof option.engine === 'string' && option.engine !== 'token') {
    throw new Error('mditStrongJa: legacy engine was removed; use token (default)')
  }
  const nextOpt = deriveOptionInfo({ ...DEFAULT_OPTION, ...option })
  md.__strongJaTokenOpt = nextOpt
  patchScanDelims(md)
  registerTokenCompat(md, nextOpt)

  registerTokenPostprocess(md, nextOpt)
  ensureCoreRuleOrder(md, nextOpt.coreRulesBeforePostprocess, 'strong_ja_token_postprocess')
  registerInlineAttrsGuard(md, nextOpt)
  md.__strongJaTokenInstalled = true

  return md
}

export default mditStrongJa
