import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import MarkdownIt from 'markdown-it'
import mditStrongJa from '../index.js'

const MODES = [
  { key: 'japanese-boundary', label: 'japanese-boundary', opt: { mode: 'japanese-boundary' } },
  { key: 'japanese-boundary-guard', label: 'japanese（既定 / default）', opt: { mode: 'japanese-boundary-guard' } },
  { key: 'aggressive', label: 'aggressive', opt: { mode: 'aggressive' } },
  { key: 'compatible', label: 'compatible / markdown-it', opt: { mode: 'compatible' } }
]

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const escapeAttr = (value) => escapeHtml(value).replace(/"/g, '&quot;')

const slugify = (value, index) => {
  const slug = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `case-${index + 1}${slug ? `-${slug}` : ''}`
}

const normalizeCsv = (value) => {
  if (!value) return []
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

const parseCases = (content) => {
  const lines = content.split(/\r?\n/)
  const cases = []
  let current = null
  let currentField = null

  const pushCurrent = () => {
    if (!current) return
    current.intent = (current.intent || '').trim()
    current.preferred = normalizeCsv(current.preferredRaw || '')
    current.acceptable = normalizeCsv(current.acceptableRaw || '')
    current.focus = (current.focus || '').trim()
    current.markdown = (current.markdown || '').replace(/\n+$/, '')
    cases.push(current)
    current = null
    currentField = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd()
    if (line.startsWith('#')) continue

    const header = line.match(/^\[(.+?)\]$/)
    if (header) {
      const tag = header[1].trim()
      const lower = tag.toLowerCase()
      if (lower.startsWith('case')) {
        pushCurrent()
        current = {
          name: tag.slice(4).trim() || `case-${cases.length + 1}`,
          title: '',
          intent: '',
          preferredRaw: '',
          acceptableRaw: '',
          focus: '',
          markdown: ''
        }
        continue
      }
      if (lower === 'title' || lower === 'intent') currentField = lower
      else if (lower === 'preferred') currentField = 'preferredRaw'
      else if (lower === 'acceptable') currentField = 'acceptableRaw'
      else if (lower === 'focus') currentField = 'focus'
      else if (lower === 'markdown') currentField = 'markdown'
      else currentField = null
      continue
    }

    if (!current || !currentField) continue
    if (currentField === 'markdown') current[currentField] += line + '\n'
    else current[currentField] += (current[currentField] ? '\n' : '') + line
  }

  pushCurrent()
  return cases
}

const validateCases = (cases) => {
  const knownModes = new Set(MODES.map((mode) => mode.key))
  const names = new Set()
  for (let i = 0; i < cases.length; i++) {
    const testCase = cases[i]
    if (names.has(testCase.name)) {
      throw new Error(`duplicate case name: ${testCase.name}`)
    }
    names.add(testCase.name)
    if (!testCase.markdown) throw new Error(`missing markdown: ${testCase.name}`)
    if (testCase.preferred.length === 0) throw new Error(`missing preferred mode: ${testCase.name}`)
    const declaredModes = [...testCase.preferred, ...testCase.acceptable]
    for (let m = 0; m < declaredModes.length; m++) {
      if (!knownModes.has(declaredModes[m])) {
        throw new Error(`unknown mode "${declaredModes[m]}": ${testCase.name}`)
      }
    }
  }
}

const countPreferredTotals = (cases) => {
  const counts = Object.create(null)
  for (let i = 0; i < MODES.length; i++) counts[MODES[i].key] = 0
  for (let i = 0; i < cases.length; i++) {
    const preferred = cases[i].preferred
    for (let j = 0; j < preferred.length; j++) {
      if (counts[preferred[j]] !== undefined) counts[preferred[j]]++
    }
  }
  return counts
}

const MODE_ORDER = Object.fromEntries(MODES.map((mode, index) => [mode.key, index]))

const describeModeRole = (modeKey, testCase) => {
  if (testCase.preferred.includes(modeKey)) return 'preferred'
  if (testCase.acceptable.includes(modeKey)) return 'acceptable'
  return 'neutral'
}

const sortRenderedModes = (renderedModes) => {
  const roleRank = {
    preferred: 0,
    acceptable: 1,
    neutral: 2
  }
  return renderedModes.slice().sort((a, b) => {
    const roleDiff = roleRank[a.role] - roleRank[b.role]
    if (roleDiff !== 0) return roleDiff
    return MODE_ORDER[a.key] - MODE_ORDER[b.key]
  })
}

const buildModeBadge = (role) => {
  if (role === 'preferred') return '<span class="badge preferred">推奨 / Preferred</span>'
  if (role === 'acceptable') return '<span class="badge acceptable">許容 / Acceptable</span>'
  return '<span class="badge neutral">比較 / Compare</span>'
}

const buildModeChips = (modeKeys, fallback = '-') => {
  if (!modeKeys || modeKeys.length === 0) return escapeHtml(fallback)
  return modeKeys.map((key) => {
    const mode = MODES.find((candidate) => candidate.key === key)
    const label = mode ? mode.label : key
    return `<span class="mode-chip">${escapeHtml(label)}</span>`
  }).join('')
}

const decorateRenderedHtml = (html) => {
  return html
    .split(/(<[^>]+>)/g)
    .map((part) => {
      if (!part || part.charAt(0) === '<') return part
      return part.replace(/\*/g, '<span class="literal-star">*</span>')
    })
    .join('')
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const inputArg = process.argv[2] || 'author-intent-cases.txt'
const outArg = process.argv[3] || 'author-intent-cases.html'
const inputPath = path.resolve(__dirname, inputArg.replace(/^\.\//, ''))
const outputPath = path.resolve(__dirname, outArg.replace(/^\.\//, ''))

const cases = parseCases(fs.readFileSync(inputPath, 'utf8'))
validateCases(cases)
const markdownIt = new MarkdownIt()
const modeRenderers = Object.fromEntries(MODES.map((mode) => [mode.key, new MarkdownIt().use(mditStrongJa, mode.opt)]))
const preferredTotals = countPreferredTotals(cases)
const preferredOutputCoverage = Object.fromEntries(MODES.map((mode) => [mode.key, 0]))
const sourcePreferredOutputGroups = new Map()

let caseHtml = ''
let caseIndexHtml = ''
for (let i = 0; i < cases.length; i++) {
  const testCase = cases[i]
  const caseId = slugify(testCase.name, i)
  const name = escapeHtml(testCase.name)
  const title = testCase.title
    ? `${escapeHtml(testCase.title)} <span class="case-name" lang="en">${name}</span>`
    : name
  const markdownItHtml = markdownIt.render(testCase.markdown)
  const renderedModes = MODES.map((mode) => {
    const html = modeRenderers[mode.key].render(testCase.markdown)
    return {
      ...mode,
      html,
      role: describeModeRole(mode.key, testCase),
      sameAsMarkdownIt: html === markdownItHtml
    }
  })
  const preferredHtml = new Set(renderedModes
    .filter((mode) => mode.role === 'preferred')
    .map((mode) => mode.html))
  let sourceGroups = sourcePreferredOutputGroups.get(testCase.markdown)
  if (!sourceGroups) {
    sourceGroups = new Set()
    sourcePreferredOutputGroups.set(testCase.markdown, sourceGroups)
  }
  sourceGroups.add(JSON.stringify(Array.from(preferredHtml).sort()))
  for (let m = 0; m < renderedModes.length; m++) {
    const mode = renderedModes[m]
    mode.preferredOutputMatch = preferredHtml.has(mode.html)
    if (mode.preferredOutputMatch) preferredOutputCoverage[mode.key]++
  }
  const rendered = sortRenderedModes(renderedModes)

  const preferredLabels = testCase.preferred.map((key) =>
    key === 'japanese-boundary-guard' ? 'japanese' : key
  ).join(', ') || '-'

  caseIndexHtml += `
        <li>
          <a href="#${escapeAttr(caseId)}">
            <span class="case-index-no">${i + 1}</span>
            <span class="case-index-main">
              <span class="case-index-title">${title}</span>
              <span class="case-index-meta">推奨 / Preferred　${escapeHtml(preferredLabels)}</span>
            </span>
          </a>
        </li>`

  caseHtml += `
  <section class="case" id="${escapeAttr(caseId)}">
    <header class="case-header">
      <div>
        <p class="eyebrow">ケース / Case ${i + 1}</p>
        <h2>${title}</h2>
      </div>
      <div class="case-links">
        <a href="#index">一覧に戻る / Back to index</a>
        <a href="#top">先頭に戻る / Back to top</a>
      </div>
    </header>
    <div class="intent-grid">
      <section class="intent-card intent-main">
        <h3>執筆者の意図 / Author intent</h3>
        <p>${escapeHtml(testCase.intent)}</p>
      </section>
      <section class="intent-card">
        <h3>推奨 / Preferred</h3>
        <div class="mode-chip-row">${buildModeChips(testCase.preferred)}</div>
      </section>
      <section class="intent-card">
        <h3>許容 / Acceptable</h3>
        <div class="mode-chip-row">${buildModeChips(testCase.acceptable)}</div>
      </section>
      <section class="intent-card intent-focus">
        <h3>確認のポイント / Focus</h3>
        <p>${escapeHtml(testCase.focus)}</p>
      </section>
    </div>
    <div class="markdown-block">
      <div class="block-label">入力した Markdown / Markdown source</div>
      <pre class="source markdown-source">${escapeHtml(testCase.markdown)}</pre>
    </div>
    <div class="grid">${rendered.map((mode) => `
      <article class="mode-card role-${mode.role}">
        <header>
          <div class="title-row">
            <h3>${escapeHtml(mode.label)}</h3>
            <div class="badges">
              ${buildModeBadge(mode.role)}${mode.role !== 'preferred' && mode.preferredOutputMatch ? '\n              <span class="badge output-match">推奨と同じ出力 / Same output as preferred</span>' : ''}
              <span class="badge ${mode.sameAsMarkdownIt ? 'same' : 'diff'}">${mode.sameAsMarkdownIt ? '標準と一致 / Same as markdown-it' : '標準と異なる / Diff from markdown-it'}</span>
            </div>
          </div>
          <details class="html-toggle">
            <summary>出力 HTML / HTML Source</summary>
            <pre class="source html-source">${escapeHtml(mode.html)}</pre>
          </details>
        </header>
        <div class="rendered">${decorateRenderedHtml(mode.html)}</div>
      </article>`).join('')}
    </div>
  </section>`
}

let sameSourceAmbiguityCount = 0
for (const sourceGroups of sourcePreferredOutputGroups.values()) {
  if (sourceGroups.size > 1) sameSourceAmbiguityCount++
}

const summaryRows = MODES.map((mode) => {
  return `<tr><th>${escapeHtml(mode.label)}</th><td>${preferredTotals[mode.key] || 0}</td><td>${preferredOutputCoverage[mode.key] || 0}/${cases.length}</td></tr>`
}).join('')

const html = `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>執筆者の意図と強調の比較 / Author Intent Cases</title>
  <style>
    :root {
      --bg: #f7f7f5;
      --card: #ffffff;
      --line: #d8d8d4;
      --text: #20242a;
      --muted: #68707a;
      --preferred-bg: #f3fbf5;
      --preferred-line: #86b894;
      --acceptable-bg: #fffaf0;
      --acceptable-line: #d8bd72;
      --neutral-bg: #fafafa;
      --neutral-line: #d7dde5;
      --same-bg: #f2faf5;
      --same-fg: #276749;
      --diff-bg: #fff7f0;
      --diff-fg: #9a4d16;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: "Yu Gothic UI", "Hiragino Kaku Gothic ProN", "Segoe UI", sans-serif;
      line-height: 1.75;
    }
    main { max-width: 1280px; margin: 0 auto; padding: 18px; }
    h1 { margin: 0 0 8px; font-size: 30px; letter-spacing: -0.02em; }
    h2, h3 { line-height: 1.35; }
    h1 small, h2 small { font-size: 0.7em; font-weight: 500; color: var(--muted); margin-left: 6px; }
    .panel h2 { margin: 0 0 8px; font-size: 20px; }
    .case-name {
      display: block;
      margin-top: 2px;
      color: var(--muted);
      font-weight: 400;
      font-size: 12px;
      overflow-wrap: anywhere;
    }
    .lead { margin: 0 0 8px; color: var(--muted); font-size: 14px; }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 12px 0 16px;
    }
    .toolbar button {
      border: 1px solid var(--line);
      border-radius: 999px;
      background: #fff;
      color: #374151;
      padding: 6px 12px;
      cursor: pointer;
      font: inherit;
      font-size: 13px;
    }
    .toolbar button:hover { background: #f3f4f6; border-color: #a8a8a2; }
    .panel, .case {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 14px;
      margin-bottom: 14px;
    }
    .summary-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 14px;
    }
    .summary-table th, .summary-table td {
      border: 1px solid var(--line);
      padding: 8px 10px;
      text-align: left;
    }
    .summary-table thead th { background: #f7f2e8; }
    .notes { margin: 8px 0 0; padding-left: 18px; color: var(--muted); }
    .notes li { margin: 4px 0; }
    .case-index {
      list-style: none;
      padding: 0;
      margin: 12px 0 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 8px;
    }
    .case-index li { margin: 0; }
    .case-index a {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 8px;
      align-items: start;
      min-height: 100%;
      color: inherit;
      text-decoration: none;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: #fff;
      padding: 8px 10px;
    }
    .case-index a:hover {
      border-color: #9ca3af;
      background: #f7fafc;
    }
    .case-index-no {
      display: inline-grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 999px;
      background: #4b5563;
      color: #fff;
      font-size: 12px;
      font-weight: 700;
    }
    .case-index-main {
      display: grid;
      gap: 2px;
      min-width: 0;
    }
    .case-index-title {
      overflow-wrap: anywhere;
      font-size: 14px;
      font-weight: 700;
      line-height: 1.35;
    }
    .case-index-meta {
      color: var(--muted);
      font-size: 12px;
      overflow-wrap: anywhere;
      line-height: 1.35;
    }
    .case-header {
      display: flex;
      align-items: start;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid rgba(0, 0, 0, 0.08);
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .case h2 { margin: 0; font-size: 20px; }
    .eyebrow {
      margin: 0 0 2px;
      color: var(--muted);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .case-links { display: flex; gap: 16px; }
    .case-links a {
      color: var(--muted);
      font-size: 12px;
      text-decoration: none;
      white-space: nowrap;
    }
    .case-links a:hover { color: #111827; text-decoration: underline; }
    .intent-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.3fr) minmax(180px, 0.7fr) minmax(180px, 0.7fr);
      gap: 8px;
      margin-bottom: 10px;
    }
    .intent-card {
      border: 1px solid rgba(0, 0, 0, 0.08);
      border-radius: 10px;
      background: #fff;
      padding: 8px 10px;
      min-width: 0;
    }
    .intent-card.intent-main { grid-column: span 1; }
    .intent-card.intent-focus { grid-column: 1 / -1; }
    .intent-card h3 {
      margin: 0 0 4px;
      color: #374151;
      font-size: 12px;
      font-weight: 700;
    }
    .intent-card p {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
    }
    details { margin-bottom: 8px; }
    summary { cursor: pointer; color: #374151; font-size: 12px; }
    .markdown-block {
      margin-bottom: 10px;
    }
    .block-label {
      margin: 0 0 4px;
      color: #374151;
      font-size: 12px;
      font-weight: 700;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 10px;
      align-items: stretch;
    }
    .mode-card {
      border: 1px solid var(--neutral-line);
      background: var(--neutral-bg);
      border-radius: 10px;
      padding: 10px;
      display: grid;
      grid-template-rows: auto 1fr;
      gap: 6px;
    }
    @supports (grid-template-rows: subgrid) {
      .mode-card {
        grid-row: span 2;
        grid-template-rows: subgrid;
      }
    }
    .mode-card.role-preferred {
      border-color: var(--preferred-line);
      background: var(--preferred-bg);
      border-left-width: 4px;
    }
    .mode-card.role-acceptable {
      border-color: var(--acceptable-line);
      background: var(--acceptable-bg);
      border-left-width: 4px;
    }
    .mode-card header {
      display: block;
      margin-bottom: 6px;
    }
    .title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
      min-width: 0;
    }
    .mode-card h3 { margin: 0; font-size: 14px; line-height: 1.35; }
    .html-toggle {
      margin: 6px 0 0;
    }
    .html-toggle summary {
      display: list-item;
      list-style-position: inside;
      width: fit-content;
      padding: 2px 8px;
      border: 1px solid rgba(0, 0, 0, 0.14);
      border-radius: 999px;
      background: #fff;
      white-space: nowrap;
    }
    .html-toggle pre.source {
      margin-top: 8px;
    }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; }
    .mode-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .mode-chip {
      display: inline-flex;
      overflow-wrap: anywhere;
      align-items: center;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      background: #fff;
      color: #334155;
      padding: 2px 7px;
      font-size: 11px;
      line-height: 1.4;
    }
    .badge {
      border-radius: 999px;
      padding: 2px 8px;
      font-size: 11px;
      border: 1px solid transparent;
      background: #fff;
    }
    .badge.preferred {
      background: #dcfce7;
      color: #166534;
      border-color: #86efac;
    }
    .badge.acceptable {
      background: #fef3c7;
      color: #92400e;
      border-color: #fcd34d;
    }
    .badge.neutral {
      background: #eef2ff;
      color: #4338ca;
      border-color: #c7d2fe;
    }
    .badge.output-match {
      background: #e0f2fe;
      color: #075985;
      border-color: #7dd3fc;
    }
    .badge.same {
      background: var(--same-bg);
      color: var(--same-fg);
      border-color: #86efac;
    }
    .badge.diff {
      background: var(--diff-bg);
      color: var(--diff-fg);
      border-color: #fdba74;
    }
    .rendered {
      border: 1px dashed rgba(0, 0, 0, 0.12);
      border-radius: 8px;
      background: #fff;
      padding: 9px 12px;
      min-height: 0;
      line-height: 1.75;
      font-size: 16px;
    }
    .rendered p { margin: 0; }
    .rendered em {
      color: #9a3412;
      background: #fff7ed;
      border-radius: 4px;
      padding: 0 2px;
    }
    .rendered strong {
      color: #991b1b;
      background: #fef2f2;
      border-radius: 4px;
      padding: 0 2px;
    }
    .rendered code {
      color: #334155;
      background: #eef2f7;
      border-radius: 4px;
      padding: 0 3px;
      font-size: 0.92em;
    }
    .literal-star {
      color: #166534;
      background: #e7f8ec;
      border-radius: 3px;
      padding: 0 1px;
      font-weight: 700;
    }
    pre.source {
      margin: 0;
      padding: 8px 10px;
      border: 1px solid rgba(0, 0, 0, 0.12);
      border-radius: 8px;
      background: #fff;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font-family: "Cascadia Code", "Consolas", monospace;
      font-size: 12px;
      line-height: 1.55;
    }
    .markdown-source {
      background: #f4f4f5;
      color: #111827;
      border-color: #d4d4d8;
    }
    @media (max-width: 720px) {
      main { padding: 12px; }
      h1 { font-size: 24px; }
      .intent-grid { grid-template-columns: 1fr; }
      .grid { grid-template-columns: 1fr; }
      .case-header {
        display: grid;
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <main id="top">
    <h1>執筆者の意図と強調の比較 <small lang="en">Author-Intent Naturalness Cases</small></h1>
    <p class="lead">執筆者が強調したい範囲と、各モードで実際に強調される範囲を見比べます。<a href="#index">ケース一覧 / Case index</a> から各例に移動できます。</p>
    <div class="toolbar" aria-label="表示の切り替え / Display controls">
      <button type="button" data-toggle-html="open">HTML をすべて開く / Open all HTML source</button>
      <button type="button" data-toggle-html="close">HTML をすべて閉じる / Close all HTML source</button>
    </div>

    <section class="panel">
      <h2>見方 <small lang="en">How to use</small></h2>
      <ul class="notes">
        <li>既定の <code>japanese</code> は <code>japanese-boundary-guard</code> と同じモードです。</li>
        <li>「執筆者の意図」と「確認のポイント」を読んでから、入力した Markdown と各モードの出力を見比べてください。</li>
        <li>意図に最も合うと考えたモードを「推奨」、ほかに受け入れられるモードを「許容」としています。標準の出力は、プラグインを使わない markdown-it の結果です。</li>
        <li>同じ入力に異なる意図を設定した組み合わせが ${sameSourceAmbiguityCount} 組あります。複数の文がある例では、前の文の星印が次の文に影響しないかも確認できます。</li>
        <li>「推奨と同じ出力」は、推奨モードと HTML が一致した件数です。複数のモードが同じ結果を出せば、それぞれに数えます。集計はこの例だけを対象としています。</li>
      </ul>
      <table class="summary-table">
        <thead><tr><th>モード / Mode</th><th>推奨に選んだ件数 / Assigned preferred count</th><th>推奨と同じ出力 / Preferred-output coverage</th></tr></thead>
        <tbody>${summaryRows}</tbody>
      </table>
    </section>

    <section class="panel" id="index">
      <h2>ケース一覧 <small lang="en">Case index</small></h2>
      <p class="lead">見出しを選ぶと、該当するケースの入力と出力に移動します。</p>
      <ol class="case-index">${caseIndexHtml}
      </ol>
    </section>

${caseHtml}
  </main>
  <script>
    document.querySelectorAll('[data-toggle-html]').forEach((button) => {
      button.addEventListener('click', () => {
        const open = button.getAttribute('data-toggle-html') === 'open'
        document.querySelectorAll('.html-toggle').forEach((details) => {
          details.open = open
        })
      })
    })
  </script>
</body>
</html>`

fs.writeFileSync(outputPath, html, 'utf8')
console.log(`wrote ${outputPath}`)
console.log(`cases=${cases.length} same_source_ambiguity_groups=${sameSourceAmbiguityCount}`)
for (let i = 0; i < MODES.length; i++) {
  const key = MODES[i].key
  console.log(
    `${key}: assigned_preferred=${preferredTotals[key] || 0} ` +
    `preferred_output_coverage=${preferredOutputCoverage[key] || 0}/${cases.length}`
  )
}
