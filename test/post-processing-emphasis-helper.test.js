import assert from 'assert'
import { pathToFileURL } from 'url'
import MarkdownIt from 'markdown-it'
import {
  rebuildInlineLevels,
  rebuildInlineLevelsFrom,
  fixTrailingStrong,
  fixEmOuterStrongSequence,
  fixLeadingAsteriskEm
} from '../src/token-core.js'
import { sanitizeEmStrongBalance } from '../src/token-postprocess/emphasis-balance.js'
import {
  scanInlinePostprocessSignals,
  INLINE_REPAIR_TAIL_AFTER_LINK,
  INLINE_REPAIR_LEADING_ASTERISK_EM,
  INLINE_REPAIR_BALANCE_SANITIZE
} from '../src/token-postprocess/guards.js'

const Token = MarkdownIt.Token
const isWhiteSpace = new MarkdownIt().utils.isWhiteSpace

const createTextToken = (content) => {
  const token = new Token('text', '', 0)
  token.content = content
  return token
}

const createWrapperToken = (type, markup) => {
  const tag = type.startsWith('strong') ? 'strong' : 'em'
  const nesting = type.endsWith('_open') ? 1 : -1
  const token = new Token(type, tag, nesting)
  token.markup = markup
  return token
}

const createLinkToken = (type) => {
  const nesting = type === 'link_open' ? 1 : -1
  return new Token(type, 'a', nesting)
}

const summarizeTokens = (tokens) => {
  return tokens.map((token) => ({
    type: token.type,
    tag: token.tag,
    nesting: token.nesting,
    level: token.level,
    markup: token.markup || '',
    content: token.content || ''
  }))
}

const trackEarliestChange = () => {
  let earliest
  const mark = (idx) => {
    if (earliest === undefined || idx < earliest) earliest = idx
  }
  return {
    mark,
    get earliest () {
      return earliest
    }
  }
}

export const runPostprocessEmphasisHelperTests = () => {
  let allPass = true
  const runCase = (name, fn) => {
    try {
      fn()
    } catch (err) {
      console.log(`Test [postprocess emphasis helper, ${name}] >>>`)
      console.log(err)
      allPass = false
    }
  }

  runCase('full and suffix level rebuilds match markdown-it at every token boundary', () => {
    const tokens = new MarkdownIt().parseInline('*前* [**猫**と*犬*](u) 後')[0].children
    const expected = tokens.map(token => token.level)
    for (const token of tokens) token.level = -1
    rebuildInlineLevels(tokens)
    assert.deepStrictEqual(tokens.map(token => token.level), expected)
    for (let from = 0; from < tokens.length; from++) {
      for (let i = from; i < tokens.length; i++) tokens[i].level = -1
      rebuildInlineLevelsFrom(tokens, from)
      assert.deepStrictEqual(tokens.map(token => token.level), expected, 'from ' + from)
    }
  })

  runCase('fixTrailingStrong promotes outer em wrapper to strong and keeps inner em span', () => {
    const tokens = [
      createWrapperToken('em_open', '*'),
      createWrapperToken('em_open', '*'),
      createTextToken('inner'),
      createWrapperToken('em_close', '*'),
      createTextToken('tail'),
      createWrapperToken('em_close', '*'),
      createTextToken('after**')
    ]
    const tracker = trackEarliestChange()

    assert.strictEqual(fixTrailingStrong(tokens, tracker.mark), true)
    assert.strictEqual(tracker.earliest, 0)
    rebuildInlineLevelsFrom(tokens, tracker.earliest)

    assert.deepStrictEqual(summarizeTokens(tokens), [
      { type: 'strong_open', tag: 'strong', nesting: 1, level: 0, markup: '**', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: 'inner' },
      { type: 'em_open', tag: 'em', nesting: 1, level: 1, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 2, markup: '', content: 'tail' },
      { type: 'em_close', tag: 'em', nesting: -1, level: 1, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: 'after' },
      { type: 'strong_close', tag: 'strong', nesting: -1, level: 0, markup: '**', content: '' }
    ])
  })

  runCase('fixTrailingStrong leaves simple emphasis and intervening strong unchanged', () => {
    const em = () => createWrapperToken('em_open', '*')
    const close = () => createWrapperToken('em_close', '*')
    for (const inner of [
      [createTextToken('plain')],
      [em(), createTextToken('nested'), close(), createWrapperToken('strong_open', '**'),
        createTextToken('strong'), createWrapperToken('strong_close', '**')]
    ]) {
      const tokens = [em(), ...inner, close(), createTextToken('tail**')]
      const before = summarizeTokens(tokens)
      assert.strictEqual(fixTrailingStrong(tokens), false)
      assert.deepStrictEqual(summarizeTokens(tokens), before)
    }
  })

  runCase('fixEmOuterStrongSequence rewrites malformed em-em-strong ordering into balanced strong+em', () => {
    const tokens = [
      createWrapperToken('em_open', '*'),
      createWrapperToken('em_open', '*'),
      createTextToken('left'),
      createWrapperToken('em_close', '*'),
      createTextToken('mid'),
      createWrapperToken('em_close', '*'),
      createTextToken('right'),
      createWrapperToken('strong_open', '**')
    ]
    const tracker = trackEarliestChange()

    assert.strictEqual(fixEmOuterStrongSequence(tokens, tracker.mark), true)
    assert.strictEqual(tracker.earliest, 0)
    rebuildInlineLevelsFrom(tokens, tracker.earliest)

    assert.deepStrictEqual(summarizeTokens(tokens), [
      { type: 'strong_open', tag: 'strong', nesting: 1, level: 0, markup: '**', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: 'left' },
      { type: 'em_open', tag: 'em', nesting: 1, level: 1, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 2, markup: '', content: 'mid' },
      { type: 'em_close', tag: 'em', nesting: -1, level: 1, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: 'right' },
      { type: 'strong_close', tag: 'strong', nesting: -1, level: 0, markup: '**', content: '' }
    ])
  })

  runCase('outer strong repair skips false starts and keeps empty text and metadata', () => {
    const first = createWrapperToken('em_open', '*')
    const outer = createWrapperToken('em_open', '*')
    const empty = createTextToken('')
    const left = createTextToken('left')
    left.meta = { original: true }
    const mid = createTextToken('mid')
    const right = createTextToken('right')
    const tokens = [
      first, outer, createWrapperToken('em_open', '*'), empty, left,
      createWrapperToken('em_close', '*'), mid, createWrapperToken('em_close', '*'),
      right, createWrapperToken('strong_open', '**')
    ]
    const tracker = trackEarliestChange()
    assert.strictEqual(fixEmOuterStrongSequence(tokens, tracker.mark), true)
    assert.strictEqual(tracker.earliest, 1)
    assert.strictEqual(first.type, 'em_open')
    assert.strictEqual(outer.type, 'strong_open')
    assert.strictEqual(tokens[2], empty)
    assert.strictEqual(tokens[3], left)
    assert.deepStrictEqual(left.meta, { original: true })
    assert.strictEqual(tokens[5], mid)
    assert.strictEqual(tokens[7], right)
  })

  runCase('fixLeadingAsteriskEm moves a qualifying leading star into the link-local emphasis span', () => {
    const tokens = [
      createLinkToken('link_open'),
      createTextToken(' *a'),
      createWrapperToken('em_open', '*'),
      createTextToken('b'),
      createWrapperToken('em_close', '*'),
      createLinkToken('link_close')
    ]
    const tracker = trackEarliestChange()

    assert.strictEqual(fixLeadingAsteriskEm(tokens, isWhiteSpace, tracker.mark), true)
    assert.strictEqual(tracker.earliest, 1)
    rebuildInlineLevelsFrom(tokens, tracker.earliest)

    assert.deepStrictEqual(summarizeTokens(tokens), [
      { type: 'link_open', tag: 'a', nesting: 1, level: 0, markup: '', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: ' ' },
      { type: 'em_open', tag: 'em', nesting: 1, level: 1, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 2, markup: '', content: 'a' },
      { type: 'em_close', tag: 'em', nesting: -1, level: 1, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: 'b*' },
      { type: 'link_close', tag: 'a', nesting: -1, level: 0, markup: '', content: '' }
    ])
  })

  runCase('unmatched emphasis in a link does not search earlier links for an opener', () => {
    let reads = 0
    const tokens = [{
      get type () {
        reads++
        return 'text'
      }
    }]
    for (let i = 0; i < 100; i++) {
      tokens.push(createLinkToken('link_open'), createTextToken(' *a'),
        createWrapperToken('em_close', '*'), createLinkToken('link_close'))
    }
    assert.strictEqual(fixLeadingAsteriskEm(tokens, isWhiteSpace), false)
    assert.strictEqual(reads, 1)
  })

  runCase('sanitizeEmStrongBalance demotes unmatched wrappers to literal marker text and keeps balanced pairs', () => {
    const tokens = [
      createWrapperToken('strong_close', '**'),
      createWrapperToken('em_open', '*'),
      createTextToken('ok'),
      createWrapperToken('em_close', '*'),
      createWrapperToken('strong_open', '**')
    ]
    const changedAt = []

    assert.strictEqual(sanitizeEmStrongBalance(tokens, (idx) => changedAt.push(idx)), true)
    rebuildInlineLevelsFrom(tokens, 0)

    assert.deepStrictEqual(changedAt, [0, 4])
    assert.deepStrictEqual(summarizeTokens(tokens), [
      { type: 'text', tag: '', nesting: 0, level: 0, markup: '', content: '**' },
      { type: 'em_open', tag: 'em', nesting: 1, level: 0, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 1, markup: '', content: 'ok' },
      { type: 'em_close', tag: 'em', nesting: -1, level: 0, markup: '*', content: '' },
      { type: 'text', tag: '', nesting: 0, level: 0, markup: '', content: '**' }
    ])
  })

  runCase('Japanese detection skips ASCII but checks symbols and astral text after it', () => {
    const prefix = 'English 123 * '.repeat(100)
    for (const token of [createTextToken(''), new Token('code_inline', 'code', 0)]) {
      for (const [suffix, expected] of [['', false], ['é😀', false], ['😀𠮷', true], ['。', true], ['a', false]]) {
        token.content = prefix + suffix
        assert.strictEqual(scanInlinePostprocessSignals([token], true).hasJapaneseContext, expected)
      }
    }
  })

  runCase('scanInlinePostprocessSignals keeps balanced asterisk wrappers out of sanitize-risk path', () => {
    const tokens = [
      createWrapperToken('strong_open', '**'),
      createTextToken('left'),
      createWrapperToken('em_open', '*'),
      createTextToken('mid'),
      createWrapperToken('em_close', '*'),
      createWrapperToken('strong_close', '**'),
      createLinkToken('link_open'),
      createLinkToken('link_close')
    ]

    assert.deepStrictEqual(scanInlinePostprocessSignals(tokens), {
      hasEmphasis: true,
      hasLinkOpen: true,
      hasLinkClose: true,
      hasCodeInline: false,
      hasJapaneseContext: false,
      hasTextStrongMarker: false,
      repairMask: INLINE_REPAIR_TAIL_AFTER_LINK | INLINE_REPAIR_LEADING_ASTERISK_EM,
      hasAsteriskWrapperImbalance: false
    })
  })

  runCase('scanInlinePostprocessSignals flags cross-nested asterisk wrappers as sanitize-risk', () => {
    const tokens = [
      createWrapperToken('strong_open', '**'),
      createWrapperToken('em_open', '*'),
      createTextToken('oops'),
      createWrapperToken('strong_close', '**'),
      createWrapperToken('em_close', '*')
    ]

    assert.deepStrictEqual(scanInlinePostprocessSignals(tokens), {
      hasEmphasis: true,
      hasLinkOpen: false,
      hasLinkClose: false,
      hasCodeInline: false,
      hasJapaneseContext: false,
      hasTextStrongMarker: false,
      repairMask: INLINE_REPAIR_BALANCE_SANITIZE,
      hasAsteriskWrapperImbalance: true
    })
  })

  runCase('strong promotion needs a text marker, not a marker inside code', () => {
    const code = { type: 'code_inline', content: '**' }
    assert.strictEqual(scanInlinePostprocessSignals([code, createTextToken('*')]).hasTextStrongMarker, false)
    assert.strictEqual(scanInlinePostprocessSignals([code, createTextToken('**。')]).hasTextStrongMarker, true)
  })

  if (allPass) {
    console.log('Passed postprocess emphasis helper tests.')
  }
  return allPass
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!runPostprocessEmphasisHelperTests()) {
    process.exitCode = 1
  }
}
