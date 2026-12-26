# Postprocess Notes (Token-Only)

## 1. Status

- Token-only migration for postprocess runtime is complete (`src/token-postprocess.js` re-export + `src/token-postprocess/*.js` modules).
- Runtime inline-parser fallback (`md.inline.parse`) is removed.
- Repair policy is now:
  - fix known malformed shapes with token-only transforms
  - keep unknown/low-confidence shapes unchanged (fail-closed)
- Current regression gates are green:
  - `npm run test:all`
  - `npm run test:postprocess-gate`
  - `node test/post-processing-progress.test.js`
  - `node test/post-processing-noop.test.js`
  - `npm run analyze:postprocess-calls -- --count 2500 --seed <fixed-seed>`

## 2. Runtime Workflow

### 2.1 Entry and Rule Registration

- Entry: `index.js`
- Postprocess rule: `registerTokenPostprocess` in `src/token-postprocess/orchestrator.js` (re-exported from `src/token-postprocess.js`)
- Runtime skips:
  - `mode: compatible`
  - `postprocess: false`
  - either inline `emphasis` rule is disabled

### 2.2 Inline Pre-Scan And Facts

For each candidate `inline` token, postprocess now builds one lightweight facts object and fills the rest lazily.

Initial pre-scan captures:

- marker presence (`*`) in inline content before touching children
- a literal `[` in text before looking up reference definitions, plus bracket context from inline content for code and reference candidates
- adjacent asterisk `em_open` tokens and an asterisk `em_close` just before `link_close`, ignoring empty text when looking for candidates
- link pair presence (`link_open` + `link_close`)
- literal `**` in text tokens, required to promote a link or inline code to strong emphasis
- existing asterisk emphasis and other emphasis, including underscore wrappers, tracked separately
- asterisk-wrapper balance risk for sanitize gating
- Japanese context only when mode is `japanese-boundary` / `japanese-boundary-guard`

The pre-scan also records `code_inline` tokens for strong-around-code activation. The first eligible broken-ref pass checks whether the document has any reference definitions and caches that boolean on the core state. Metrics stay on the render environment.

The following per-inline data is computed on demand.

- a map of `link_open` to `link_close` indexes
- broken-ref wrapper-prefix stats
- broken-ref helper fallback caches when stage hooks are not present
- earliest changed index for suffix-only `level` rebuild

For code promotion, `hasCodePromotionContext` checks the text outside code spans and resolved link labels. It runs once for candidate inlines containing both code and literal `**`. Japanese modes require Japanese prose in this text. The pass skips link labels as a unit and leaves code candidates alone when the remaining text contains unresolved square brackets. When the inline already contains asterisk emphasis, only an immediately enclosed code span can qualify.

The promotion pass reads link pairs at their original indexes. A link advances the cursor to its closing token and code uses a single token. Both paths buffer the changed interval from the first accepted match. If two spans share a text token, only its unconsumed tail can open the next span. A rejected match leaves the tail intact. The pass moves the untouched suffix at most once, writes the interval back into the original children array and invalidates the derived caches once. Existing links, code tokens, maps and metadata survive the write.

For example, `é**[東京](u)** ` repeated 640 times in a single paragraph now takes 3,840 indexed writes to the children array during the postprocess rule. Run `node test/post-processing-noop.test.js` for deterministic access checks or `npm run bench:isolated -- --corpus prose,dense` to measure rendering time separately.

A leading asterisk inside a link can move an emphasis boundary only if both spans contain complete wrapper pairs. Breaks and raw inline HTML stop the move. `fixLeadingAsteriskEm` and `fixTrailingStrong` buffer disjoint changes. Both share `writeExpandedRange` with promotion so the suffix moves at most once per stage. `fixEmOuterStrongSequence` compacts the array in place as it removes inner openers. The other emphasis fixers check the markup of every affected wrapper. The trailing repair requires the contiguous nested-emphasis pattern. Parsing and pairing of references always stay with markdown-it.

### 2.3 Broken-Ref Repair Pass (Token-Only)

Module:

- `src/token-postprocess/broken-ref.js`

Main helpers:

- `runBrokenRefRepairs`
- `findBrokenRefStart`
- `scanBrokenRefCandidates`
- `expandSegmentEndForWrapperBalance`
- `buildBrokenRefWrapperRangeSignals`
- `resolveBrokenRefCandidateGuardFlow`
- `applyBrokenRefTokenOnlyFastPath`

Flow:

1. detect broken-ref start in text tokens
2. when `link_open` is found, compute `segmentEnd` (wrapper-balanced range)
3. reject low-confidence ranges with guard checks
4. apply ordered token-only fast paths (single-pass signature + dispatch)
5. if no fast path matches, keep range unchanged (fail-closed)

When all opening brackets belong to resolved links, there is no literal `[` in text and no repair pass to run. Otherwise, `findBrokenRefStart` looks for the first text token ending in an unresolved bracket span. Each pass can start there because neither rewrite edits the preceding tokens. The first repair pass runs immediately. Only a successful repair triggers a count of remaining candidates. `scanBrokenRefCandidates` uses the same traversal and guard for both tasks. Counting does not dispatch edits or increment repair metrics. Each repair pass stops at the first edit and invalidates derived caches. The runner fills in missing signals once from the final token stream. Repeated edits can still require several scans of the candidate range.

`expandSegmentEndForWrapperBalance` tracks the depth of asterisk emphasis. `buildBrokenRefWrapperRangeSignals` checks text markers, ambiguous content and wrapper counts in one pass. Both supported patterns require a parsed asterisk strong token. Literal runs alone cannot qualify. A closing token without a matching opener of its kind in the range may belong to an enclosing span. Only then does the guard need prefix depths. The direct helper caches link pairs and depths locally when no hooks are available.

The two rewrites shift slots or remove a short prefix of the matched range. The nested emphasis repair in `fixEmOuterStrongSequence` also reuses existing slots. None of these paths spreads a variable-length token array into a function call, which can exceed the engine's argument limit on a long link label.

Current broken-ref fast paths:

- `tryFixBrokenRefStrongAroundLinkTokenOnly`
- `tryFixBrokenRefLeadingCloseThenInnerStrongBeforeLinkTokenOnly`

### 2.4 Tail Repair Pass After `link_close` (Token-Only)

Main helpers:

- `fixTailAfterLinkStrongClose`
- `tryFixTailPatternTokenOnly`
- `tryFixTailDanglingStrongCloseTokenOnly`

The scan tracks strong depth and remembers a `link_close` encountered at depth zero. A new strong boundary cancels that candidate. The first nonempty text after the link qualifies only if the next token is `strong_close`. This condition is common to both repairs and avoids scanning the rest of a balanced paragraph from every link.

When the pre-scan found balanced asterisk wrappers and no other emphasis, the scan can be skipped unless a previous stage edited the wrappers. `tryRepairTailCandidate` checks the closing marker and Japanese context before dispatch. The fixed pattern replaces its 15 input tokens. The fallback converts a dangling asterisk strong close to text.

### 2.5 Stage runner and token levels

`processInlinePostprocessToken(...)` runs three stages.

1. Activate emphasis around links or inline code with `tryActivateInlineEmphasis`.
2. Repair known broken emphasis patterns near existing links with `runInlineBrokenRefRepairStage`.
3. Adjust and balance emphasis with `runInlineEmphasisRepairStage`.

Promotion alone creates balanced pairs. When there were no earlier emphasis tokens of any kind and the broken-ref stage made no edits, the runner skips stage 3 and records `emphasisSanitize.skipped-balanced`. Existing underscore wrappers still require the full check after promotion.

After an edit, `rebuildInlineLevelsFrom` starts at the first changed token, or at zero when the index is unknown. Matching opening and closing tokens have the same level. A preceding close already has the level of the next sibling. This convention lets downstream rules such as `linkify` skip existing link contents correctly.

### 2.6 Reference ownership

markdown-it resolves full, collapsed and shortcut references during inline parsing. It has the original label spelling, including code delimiters and escapes, and enforces the shared URL and title expansion limit for links and images. The plugin leaves that decision intact. It never creates a link from a reference definition, consumes an adjacent link as a label, or splits bracket text to retry a lookup.

For example, `[**注意**] [詳細](u)` keeps the independent link to `u` even when an unrelated definition exists. A reference left unresolved by the parser stays unresolved. The broken-ref stage can still move emphasis markers around an existing link when a known pattern matches.

## 3. What Changed (Before -> Now)

Removed from runtime path:

- raw segment serialization
- island placeholder build/restore
- inline reparsing fallback (`md.inline.parse`)
- no-op reparse equivalence checks and caches

Removed helper groups:

- `buildRawFromTokens`
- `restoreIslands`
- `parseInlineWithFixes`
- related clone/equivalence/reparse-cache helpers

Effect:

- lower complexity in postprocess hot path
- no reparse side-effect risk from external parser/plugin chains
- deterministic fail-closed behavior for unknown malformed inputs

## 4. Test Mapping

### 4.1 Primary Gates

- Shared case parser utility:
  - `test/post-processing/case-file-utils.js` (`parseCaseSections`)
  - used by fail-safe/progress/noop/flow/fastpath case-file tests
- `test/options-edge.test.js`
  - mode/mditAttrs matrix
  - malformed broken-ref/tail shape regressions
  - key output expectations
- `test/post-processing-fastpath.test.js`
  - locks representative active fast-path hits via metrics
  - broken-ref: `strong-around-link`, `leading-close-then-inner-strong-before-link`
  - tail: `tail-pattern`, `tail-dangling-strong-close`
  - exercises both link repairs with a 150,000-token label
  - fixture source: `test/post-processing/fastpath-cases.txt`
- `test/post-processing-fastpath-roster.test.js`
  - locks active broken-ref fast-path roster against fixture-backed keys
  - prevents silent fast-path growth without fixture updates
- `test/post-processing-flow.test.js`
  - locks `brokenRefFlow` branch intent per reason:
    - `skip-no-text-marker`
    - `skip-guard`
    - `skip-no-active-signature`
    - `skip-no-fastpath-match`
    - `repaired`
  - verifies HTML parity/divergence against `postprocess:false` per branch expectation
  - fixture source: `test/post-processing/flow-cases.txt`
- `test/post-processing-broken-ref-helper.test.js`
  - locks direct helper parity between orchestrator-style hooks and fallback cache paths
  - checks lazy prefix depths, ambiguous candidates and repair counts across multiple passes
- `test/post-processing-emphasis-helper.test.js`
  - locks direct token-contract behavior for:
    - `fixTrailingStrong`
    - `fixEmOuterStrongSequence`, including 150,000 empty text tokens
    - `fixLeadingAsteriskEm`
    - `sanitizeEmStrongBalance`
    - `scanInlinePostprocessSignals` asterisk-wrapper balance signal
- `test/post-processing-emphasis-metrics.test.js`
  - locks representative render-time `emphasisFixers.*` and `emphasisSanitize.*` metric hits:
    - `leading-asterisk-em`
    - `em-outer-strong-sequence`
    - `trailing-strong`
    - `sanitize-em-strong-balance`
    - `attempted`
    - `attempted-after-change`
    - `repaired`
    - `skipped-balanced`
- `test/post-processing-progress.test.js`
  - verifies `postprocess:true` adds no extra `md.inline.parse` calls vs `postprocess:false`
  - fixtures: `test/post-processing/token-only-regressions.txt`
- `test/post-processing-noop.test.js`
  - heavy malformed/no-op corpus
  - asserts HTML parity with `postprocess:false`
  - checks that balanced examples with 200 links, resolved references or separate emphasis spans take a single pre-scan
  - checks the last link’s identity, metadata, wrapper maps and number of inspections when promoting 160 adjacent links
  - bounds indexed writes for dense link and code promotion, repeated emphasis repairs inside links and both nested emphasis fixes
  - fixtures: `test/post-processing/noop-heavy-cases.txt`
- `test/post-processing-link-helper.test.js`
  - checks pairing, original labels, token identity, maps and the shared link/image expansion limit
- `test/markdown-it-v15-contract.test.js`
  - checks instance isolation, linkify, attrs registration order, empty input and public runtime APIs
- `test/postprocess-gate.js` / `npm run test:postprocess-gate`
  - runs the postprocess suites and fails on extra inline parse calls
  - checks token levels, matching tags and link nesting on deterministic inputs in both `japanese` and `aggressive` modes

### 4.2 Full Regression

- `npm run test:all`
  - core fixtures
  - readme fixtures
  - map diagnostics (`npm run test:map`, which now separates structural diffs from map-quality regressions/improvements and can show structural-only rewrites with `-- --show-structural`)

### 4.3 Postprocess Call Drift Probe

- `test/material/analyze-postprocess-calls.mjs`
- command:
  - `npm run analyze:postprocess-calls -- --count 2500 --seed <fixed-seed>`
- current target snapshot:
  - `extra_renders=0`
  - `extra_calls=0`

## 5. Known Limits

- Unknown malformed shapes are intentionally left as literals (fail-closed).
- Map propagation remains range-level; per-token source precision is not guaranteed after repair.
- Block attributes belong to the active attrs plugin. For `本文\n{.x} text }`, upstream `markdown-it-attrs` 5.0.1 consumes the second line. `@peaceroad/markdown-it-attrs` 5.0.1-p7d.2 leaves it visible. Both accept the list ID in `1. 項目\n\n{#steps start=8}`. strong-ja preserves trailing spaces and tabs.
- With `mditAttrs` enabled outside `compatible`, the inline guard runs only for an active `curly_attributes` rule and a lone inline token ending in a soft break followed by candidate text. A temporary empty text token prevents upstream from looking for a missing block. Cleanup removes only that same object if it is still empty. Recheck both `parseInline` and `renderInline` with an error handler when upgrading upstream. The fork already handles this case on its own.
- CJK controls soft break removal and punctuation spacing even in paragraphs with emphasis. markdown-it renders the remaining soft breaks according to `breaks`.
- With `mditAttrs: false` outside `compatible` mode, strong-ja records soft break tokens before CJK runs and restores only those removed before a line starting with `{` after Japanese text. This also works when CJK runs before `text_join`. Hard breaks and decoded character references never enter the restoration pass.
- Keep `text_join` after postprocessing to preserve escape information. If it runs earlier, escaped stars around a link can look like a literal pair of `**` markers.
- `markdown-it` 15 keeps the code-point-aware astral delimiter behavior introduced in 14.2, and that behavior is preserved in `compatible` mode. Japanese modes add code-point-aware CJK context detection for astral Han (for example `*𠀋?*abc*` -> `<em>𠀋?</em>abc*`) but do not treat emoji/symbol-only English contexts as Japanese context (for example `*😀?*abc*` stays markdown-it-like).

## 6. Maintenance Rules

When adding/changing token-only fast paths:

1. keep guard-first, fail-closed behavior
2. avoid touching non-target tokens/attrs/meta without explicit justification
3. add or update fixtures in:
   - `test/options-edge.test.js`
   - `test/post-processing/token-only-regressions.txt`
   - `test/post-processing/noop-heavy-cases.txt` (if fuzz-mined/no-op risk)
4. run:
   - `node test/post-processing-fastpath.test.js`
   - `node test/post-processing-progress.test.js`
   - `node test/post-processing-noop.test.js`
   - `npm run test:all`

## 7. Current Evaluation

### 7.1 Stability

- Runtime inline-parser fallback is removed and the tracked progress cases remain zero-extra-call.
- Fail-safe tests and noop-heavy tests pass, which indicates current guard behavior is stable for known malformed families.
- Full regression remains green (`npm run test:all`), including fixture/readme/map test bundles.

### 7.2 Performance

- Scan-delims benchmark snapshot (`npm run bench:scan`, reference run):
  - `markdown-it`: `avg=4.261ms`
  - `japanese-boundary`: `avg=5.818ms`
  - `japanese-boundary-guard`: `avg=5.578ms`
  - `aggressive`: `avg=5.961ms`
  - `compatible`: `avg=4.174ms`
- Postprocess-call analyzer snapshot remains zero (`extra_renders=0`, `extra_calls=0`).
- Fast-path analyzer snapshot (`npm run analyze:fastpath -- --count 8000 --seed <fixed-seed> --mode aggressive`, reference run):
  - `brokenRefFastPaths`: none observed in random malformed corpus
  - `tailFastPaths`: `tail-dangling-strong-close=975`, `tail-pattern=4`
  - `brokenRefFlow`: `candidate=468`, `skip-no-text-marker=426`, `skip-no-active-signature=12`, `skip-guard=30`
- Postprocess malformed-corpus snapshot (`npm run bench:postprocess`, median, reference run):
  - `markdown-it`: `0.0721ms/doc`
  - `japanese-boundary + postprocess:on`: `0.1069ms/doc`
  - `japanese-boundary + postprocess:off`: `0.0588ms/doc`
  - `aggressive + postprocess:on`: `0.0806ms/doc`
  - `aggressive + postprocess:off`: `0.0610ms/doc`

### 7.3 Maintainability

- The orchestrator runs emphasis repairs on parsed tokens. `broken-ref.js` handles candidate selection and edits. `token-link-utils.js` pairs existing link tokens.
- Postprocess is still pattern-heavy and order-dependent in broken-ref fast paths.
- Guard predicates are still numerous; correctness is test-backed, but the remaining readability cost is concentrated in broken-ref signature/guard logic rather than the outer runner flow.
- Optional observability exists via `state.env.__strongJaPostprocessMetrics`:
  - `brokenRefFastPaths`
  - `tailFastPaths`
  - `brokenRefFlow` (candidate/skip/repaired diagnostics)
  - `brokenRefCandidateFlow` (candidate -> guard -> fast-path dispatch/result)
  - `brokenRefPasses` (budgeted/executed/repaired/stopped-no-repair)
  - `emphasisFixers` (`leading-asterisk-em`, `em-outer-strong-sequence`, `trailing-strong`, `sanitize-em-strong-balance`)
  - `emphasisSanitize` (`attempted`, `attempted-after-change`, `attempted-pre-scan-risk`, `repaired`, `no-change`, `skipped-balanced`)

### 7.4 Main Concerns

1. Fast-path growth risk:
   - Adding one-off malformed shapes can increase branching and review cost.
2. Guard interaction complexity:
   - Multiple skip predicates can hide conversion opportunities or make future behavior harder to predict.
3. Map granularity:
   - Repairs preserve range-level map continuity, not per-token precision.
4. Documentation drift risk:
   - User-facing docs must stay aligned with strict token-only behavior.
5. Retired fast-path risk:
   - three previously dormant broken-ref fast paths were removed after repeated no-hit analysis.
   - if new malformed families reappear in real corpus, they may need explicit reintroduction with fixtures.

## 8. Maintenance Plan (Ongoing)

### 8.1 Phase A: Naming/Doc Consistency Hardening

- Keep code and docs synchronized on `token-only`/`rewrite` wording.
- Remove remaining user-facing references that imply runtime parser fallback behavior.
- Keep AGENTS + docs synchronized as the source of maintenance truth.

Done when:

- no stale runtime-parser-fallback explanation remains in README/docs
- postprocess helper naming is consistent with rewrite behavior

### 8.2 Phase B: Guard Simplification Without Behavior Change

- Extract/merge related guard logic into clearer grouped predicates (noise guard, wrapper guard, delimiter guard).
- Preserve exact output by running full regression before/after each small refactor.
- Prefer structure-only refactors (no behavior changes) in separate commits.
- Progress:
  - consolidated wrapper counts, imbalance and ambiguous input checks in `buildBrokenRefWrapperRangeSignals`
  - removed the redundant count of literal strong runs once both active paths required a parsed strong token
  - shared `scanBrokenRefCandidates` between repair passes and the remaining budget calculation
- combined the initial repair and follow-up passes in one bounded loop in `runBrokenRefRepairs`
- extracted inline pre-scan helper (`scanInlinePostprocessSignals`)
- sanitizer now runs only when pre-scan or earlier repair indicates possible asterisk-wrapper imbalance
- broken-ref repairs now use a hybrid loop:
  - first run a cheap existence probe
  - execute one repair pass immediately
  - only after a successful repair, recompute the remaining guard-passed candidate budget for follow-up passes
- ranges without any strong-token fast-path signal now short-circuit to `skip-no-active-signature` before fast-path dispatch
- extracted repair loop helper (`runBrokenRefRepairs`)
- extracted per-inline orchestrator (`processInlinePostprocessToken`)
- separated forward candidate detection in `fixTailAfterLinkStrongClose` from edits in `tryRepairTailCandidate`
- moved broken-ref repair-budget precondition to inline orchestrator and delayed `scanState` allocation to repair-needed cases only
- all postprocess and full regression suites remain green

Done when:

- `src/token-postprocess/orchestrator.js` + `src/token-postprocess/guards.js` flow is shorter and easier to audit
- `npm run test:all` and postprocess-specific tests stay green

### 8.3 Phase C: Fast-Path Policy Tightening

- Keep existing fast paths, but require a strict admission rule for new ones:
  - real failing corpus sample
  - dedicated fixture in `test/options-edge.test.js` or `test/post-processing/*`
  - no-op/progress regression checks
- Keep active-path hit locks in `test/post-processing-fastpath.test.js`.
- Avoid adding speculative fast paths that do not have reproducible malformed input evidence.
- Progress:
  - retired three dormant broken-ref fast paths after repeated no-hit evidence:
    - `strong-tail-before-link`
    - `trailing-em-close-before-link`
    - `demote-isolated-strong-wrapper-before-link`
  - active broken-ref paths are now reduced to:
    - `strong-around-link`
    - `leading-close-then-inner-strong-before-link`
  - added active-signature precheck before fast-path dispatch to skip known non-matching candidates earlier
  - coupled path signature checks to the fast-path dispatch table to avoid drift between "active-signature" and "apply" logic
  - active-path locks remain green (`test/post-processing-fastpath.test.js`).

Done when:

- every active fast path has at least one explicit regression fixture
- dormant fast paths are either promoted to active with reproducible fixtures or explicitly retired
- no fixture relies on undocumented pattern behavior

### 8.4 Phase D: Performance Tracking Gate

- Add a lightweight benchmark note/checklist for release-time comparison:
  - `npm run test:postprocess-gate`
  - `npm run bench:scan`
  - `npm run bench:postprocess`
  - `npm run analyze:postprocess-calls -- --count 2500 --seed <fixed-seed>`
  - `npm run analyze:fastpath -- --count <count> --seed <fixed-seed> --mode <mode>`
- Track relative deltas per mode; focus on no-regression for `japanese-boundary` and `japanese-boundary-guard`.

Done when:

- a consistent benchmark procedure is documented and repeatable
- release checks include both correctness and performance gates

### 8.5 Phase E: Map Quality Follow-up (Optional)

- Investigate whether post-repair per-token map refinement is feasible without high complexity.
- Keep current range-level behavior if precision gain is small or risky.

Done when:

- clear keep/upgrade decision is documented with tradeoffs

### 8.6 Planning Artifact Policy

- Do not create additional one-off plan files for this topic.
- Keep active planning in `docs/note-post-processing.md`.
- Keep migration history and detailed chronology in `docs/note-post-processing-dev-log.md`.
- Create a new standalone plan document only when scope expands beyond postprocess token-only maintenance (for example a cross-module redesign).

### 8.7 Operational Checklist

1. Keep docs/tests naming consistent with strict token-only runtime.
   - README/README_JA/AGENTS/current notes should not imply runtime parser re-entry.
2. Keep deterministic malformed-corpus branch reporting in release checks.
   - Run:
     - `npm run analyze:postprocess-calls -- --count 2500 --seed <fixed-seed>`
     - `npm run analyze:fastpath -- --count 8000 --seed <fixed-seed> --mode aggressive`
   - Compare across releases:
     - `brokenRefFlow.*`
     - `brokenRefFastPaths.*`
     - `tailFastPaths.*`
3. Keep guard-path refactors behavior-preserving.
   - Verify:
     - `npm run test:all`
     - `node test/post-processing-flow.test.js`
4. Keep map policy explicit.
   - Current policy: range-level map propagation.
   - Revisit only if source-map precision becomes a hard requirement.
5. Keep fast-path lifecycle conservative.
   - Add fast paths only with reproducible malformed corpus + dedicated fixture + metrics lock.
   - Retire dormant paths after repeated no-hit evidence and fixture confirmation.
   - Keep roster lock:
     - `node test/post-processing-fastpath-roster.test.js`

## 9. Document Roles

- `docs/note-post-processing.md` (this file)
  - current implementation workflow, evaluation, and active maintenance plan
- `docs/note-post-processing-dev-log.md`
  - migration history / implementation decision log
