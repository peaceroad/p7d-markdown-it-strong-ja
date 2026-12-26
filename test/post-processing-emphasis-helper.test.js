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
import mditStrongJa from '../index.js'
import { applyBrokenRefTokenOnlyFastPath, tryFixTailPatternTokenOnly } from '../src/token-postprocess/fastpaths.js'
import { sanitizeEmStrongBalance } from '../src/token-postprocess/emphasis-balance.js'
import {
  scanInlinePostprocessSignals,
  INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE,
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

  runCase('outer strong repair keeps long runs of empty text without spreading them', () => {
    const empty = createTextToken('')
    const inner = createWrapperToken('em_open', '*')
    const end = createWrapperToken('em_close', '*')
    const count = 150000
    const tokens = [createWrapperToken('em_open', '*'), inner].concat(
      new Array(count).fill(empty), createTextToken('左'), createWrapperToken('em_close', '*'),
      createTextToken('中'), end, createTextToken('右'), createWrapperToken('strong_open', '**')
    )
    assert.strictEqual(fixEmOuterStrongSequence(tokens), true)
    assert.strictEqual(tokens.length, count + 7)
    assert.strictEqual(tokens[count], empty)
    assert.strictEqual(tokens[count + 2], inner)
    assert.strictEqual(tokens.at(-1), end)
    assert.strictEqual(end.type, 'strong_close')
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

  runCase('repairs respect each marker and retain mapped wrappers and split text', () => {
    const em = open => createWrapperToken(open ? 'em_open' : 'em_close', '*')
    for (const trailing of [false, true]) {
      const make = () => [
        em(true), em(true), createTextToken('先'), em(false), createTextToken('中'), em(false),
        createTextToken(trailing ? '後**残り' : '後'),
        ...(trailing ? [] : [createWrapperToken('strong_open', '**')])
      ]
      const fix = trailing ? fixTrailingStrong : fixEmOuterStrongSequence
      for (const index of trailing ? [0, 1, 3, 5] : [0, 1, 3, 5, 7]) {
        const tokens = make()
        tokens[index].markup = index === 7 ? '__' : '_'
        const original = summarizeTokens(tokens)
        assert.strictEqual(fix(tokens), false)
        assert.deepStrictEqual(summarizeTokens(tokens), original)
      }
      const tokens = make()
      for (const token of tokens) token.map = [2, 4]
      tokens[6].meta = { source: 'tail' }
      const inner = tokens[1]
      inner.attrSet('class', 'keep')
      assert.strictEqual(fix(tokens), true)
      assert.ok(tokens.every(t => t.map?.[0] === 2 && t.map[1] === 4))
      assert.strictEqual(tokens.find(t => t.type === 'em_open'), inner)
      if (trailing) assert.deepStrictEqual(tokens.at(-1).meta, { source: 'tail' })
    }
  })

  runCase('link and tail rewrites reject underscore wrappers without partial edits', () => {
    const strong = open => createWrapperToken(open ? 'strong_open' : 'strong_close', '**')
    const em = open => createWrapperToken(open ? 'em_open' : 'em_close', '*')
    const text = () => createTextToken('文')
    const tail = [
      text(), strong(false), text(), em(true), text(), strong(true), text(), strong(false),
      text(), em(false), text(), em(true), text(), em(false), createTextToken('結び**')
    ]
    const link = [
      strong(true), text(), strong(false), text(), strong(true), createLinkToken('link_open'),
      text(), createLinkToken('link_close'), text(), strong(false)
    ]
    const leading = [
      createLinkToken('link_open'), createTextToken('例 *星'), em(true), text(), em(false),
      createLinkToken('link_close')
    ]
    for (const [tokens, fix] of [
      [tail, () => tryFixTailPatternTokenOnly(tail, 0, tail.length - 1)],
      [link, () => applyBrokenRefTokenOnlyFastPath(link, 1, link.length - 1, new Map([[5, 7]])) === 1],
      [leading, () => fixLeadingAsteriskEm(leading, isWhiteSpace)]
    ]) {
      for (const token of tokens) {
        const original = token.markup
        if (original !== '*' && original !== '**') continue
        token.markup = '_'.repeat(original.length)
        const before = summarizeTokens(tokens)
        assert.strictEqual(fix(), false)
        assert.deepStrictEqual(summarizeTokens(tokens), before)
        token.markup = original
      }
      assert.strictEqual(fix(), true)
    }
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

  runCase('link-local emphasis cannot cross a wrapper or a line break', () => {
    const plain = new MarkdownIt()
    const labels = [
      '例 ~~星 *印~~ *斜*',
      '例 *項目\n*説明*',
      '例 *準備  \n*斜体*',
      '例 *準備\\\n*斜体*'
    ]
    for (const mode of ['japanese', 'japanese-boundary', 'aggressive', 'compatible']) {
      const md = new MarkdownIt().use(mditStrongJa, { mode })
      for (const label of labels) {
        for (const suffix of ['(u)', '[参照]\n\n[参照]: /u "題"']) {
          const src = '[' + label + ']' + suffix
          assert.strictEqual(md.render(src), plain.render(src), mode + ' ' + src)
          const stack = []
          for (const token of md.parse(src, {})[1].children) {
            if (token.nesting < 0) assert.strictEqual(stack.pop(), token.tag)
            assert.strictEqual(token.level, stack.length)
            if (token.nesting > 0) stack.push(token.tag)
            if (token.type === 'link_open' && suffix.startsWith('[')) assert.strictEqual(token.meta.label, '参照')
          }
          assert.strictEqual(stack.length, 0)
        }
      }
    }
  })

  runCase('a custom wrapper may be enclosed but never cut by a moved star', () => {
    for (const enclosed of [false, true]) {
      const open = new Token('custom_open', 'mark', 1)
      const close = new Token('custom_close', 'mark', -1)
      const star = createTextToken('例 *星')
      const tokens = [
        createLinkToken('link_open'), ...(enclosed ? [star, open] : [open, star]),
        createTextToken('中'), close, createTextToken(' '),
        createWrapperToken('em_open', '*'), createTextToken('斜'), createWrapperToken('em_close', '*'),
        createLinkToken('link_close')
      ]
      const before = summarizeTokens(tokens)
      assert.strictEqual(fixLeadingAsteriskEm(tokens, isWhiteSpace), enclosed)
      if (!enclosed) assert.deepStrictEqual(summarizeTokens(tokens), before)
      else assert.ok(tokens.indexOf(open) > 0 && tokens.indexOf(close) > tokens.indexOf(open))
    }
  })

  runCase('the split inside a link keeps text maps and metadata local to the text', () => {
    const md = new MarkdownIt().use(mditStrongJa)
    md.core.ruler.before('strong_ja_token_postprocess', 'supply_maps', state => {
      const children = state.tokens[1].children
      const text = children.find(t => t.content.includes('*強調'))
      text.map = [3, 5]
      text.meta = { source: 'label body' }
    })
    const src = '[リンク内で *強調 と `code*` と **太字** *終端*][r]\n\n[r]: /u'
    const children = md.parse(src, {})[1].children
    const i = children.findIndex(t => t.type === 'em_open')
    assert.ok(i > 0)
    assert.deepStrictEqual(children[i].map, [3, 5])
    assert.strictEqual(children[i].meta, null)
    assert.strictEqual(children[i + 1].content, '強調 と ')
    for (const token of [children[i - 1], children[i + 1]]) {
      assert.deepStrictEqual(token.map, [3, 5])
      assert.deepStrictEqual(token.meta, { source: 'label body' })
    }
    assert.strictEqual(children.find(t => t.type === 'link_open').meta.label, 'R')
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
      hasOtherEmphasis: false,
      hasLinkOpen: true,
      hasLinkClose: true,
      hasCodeInline: false,
      hasJapaneseContext: false,
      hasTextStrongMarker: false,
      hasTextOpenBracket: false,
      repairMask: INLINE_REPAIR_TAIL_AFTER_LINK,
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
      hasOtherEmphasis: false,
      hasLinkOpen: false,
      hasLinkClose: false,
      hasCodeInline: false,
      hasJapaneseContext: false,
      hasTextStrongMarker: false,
      hasTextOpenBracket: false,
      repairMask: INLINE_REPAIR_BALANCE_SANITIZE,
      hasAsteriskWrapperImbalance: true
    })
  })

  runCase('empty text keeps repair candidates visible but a real gap separates them', () => {
    for (const gap of ['', ' ', null]) {
      const between = () => gap === null ? new Token('softbreak', 'br', 0) : createTextToken(gap)
      const tokens = [
        createLinkToken('link_open'), createTextToken('[例 *前'),
        createWrapperToken('em_open', '*'), between(), createWrapperToken('em_open', '*'),
        createTextToken('中'), createWrapperToken('em_close', '*'), createTextToken('後'),
        createWrapperToken('em_close', '*'), between(), createLinkToken('link_close'),
        createWrapperToken('strong_open', '**'), createTextToken('別'), createWrapperToken('strong_close', '**')
      ]
      const facts = scanInlinePostprocessSignals(tokens, true)
      assert.strictEqual(facts.hasTextOpenBracket, true)
      assert.strictEqual(!!(facts.repairMask & INLINE_REPAIR_EM_OUTER_STRONG_SEQUENCE), gap === '')
      assert.strictEqual(!!(facts.repairMask & INLINE_REPAIR_LEADING_ASTERISK_EM), gap === '')
    }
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
