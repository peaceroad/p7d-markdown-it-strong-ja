# AGENTS

## Overview
- Entry point is `index.js`, which wires scanDelims patching, compat rules, and postprocess.
- Link pairing lives in `src/token-link-utils.js`. markdown-it owns reference resolution.
- Current postprocess workflow: `docs/note-post-processing.md`.
- Migration/development history: `docs/note-post-processing-dev-log.md`.
- Current default-mode rationale: `docs/note-mode-default.md`.

## File Map
- `index.js`: token engine entry; normalizes options and registers rules.
- `src/markdown-it-runtime.js`: markdown-it 15 public-runtime adapter (`MarkdownIt.Token`).
- `src/token-core.js`: scanDelims patch + emphasis fixers.
- `src/token-compat.js`: attrs/cjk_breaks compatibility rules.
- `src/token-postprocess.js`: postprocess entry (re-export).
- `src/token-postprocess/orchestrator.js`: postprocess runtime flow, stage dispatch, and registration.
- `src/token-postprocess/broken-ref.js`: broken-ref repair pass runner and wrapper-balanced segment handling.
- `src/token-postprocess/guards.js`: broken-ref/tail guard and signal helpers.
- `src/token-postprocess/inline-facts.js`: shared link-pair and wrapper-depth caches, invalidation and the earliest changed token index.
- `src/token-postprocess/fastpaths.js`: token-only fast-path implementations and dispatch.
- `src/token-postprocess/emphasis-balance.js` converts unmatched emphasis wrappers to literal markers.
- `src/token-link-utils.js`: pair existing link tokens within a range.
- `src/token-utils.js`: shared helpers, caches, rule ordering.

## Options and registration

- The first successful `.use(mditStrongJa, options)` fixes the installation. Check the installed sentinel before validating options. Later calls for this plugin, even with invalid options, leave the parser unchanged. A failed first validation must leave it reusable.
- Only `mode` and `postprocess` can change per render. Read own, defined values from `env.__strongJaTokenOpt`. Keep installed settings on `md.__strongJaTokenOpt` and cache resolved overrides on the current parse state. Reuse the installed settings when equivalent. Test switching in both directions with the same parser and reused environment.
- `mode` defaults to `japanese`, an alias for `japanese-boundary-guard`. This mode and `japanese-boundary` require Japanese context. `aggressive` skips that check. `compatible` delegates delimiter handling to markdown-it and bypasses repairs and compatibility edits.
- `postprocess: false` skips the runtime repair pass. Delimiter handling and registration still apply. Use `é**[東京](u)**é` to test the switch in the default mode. Its markers remain literal until the repair pass. Disabling either markdown-it `emphasis` rule also skips the repair pass.
- `coreRulesBeforePostprocess` moves already registered names ahead of `strong_ja_token_postprocess` at setup, even with postprocessing disabled. Test trimmed, duplicate and missing names, and inspect the resulting order. Moving `text_join` earlier loses escape information before link and code repairs.
- `mditAttrs` defaults to true. Setting it to false disables attrs integration and registers softbreak restoration. Only this latter setup can wrap `md.core.ruler.push`. With `patchCorePush` enabled (default), late `cjk_breaks` pushes move restoration after that rule. Check both registration orders and enable/disable after the first render. The compiled rule chain is the cache key for CJK rule activity.

## Inline parsing and compatibility

- Patch `scanDelims` once per inline-state prototype. Plain parser instances must delegate to the original method even if their environment contains overrides. Use the active parser's `md.utils` and the public markdown-it 15 `MarkdownIt.Token` API. Avoid package-internal `markdown-it/lib/*` imports.
- Preserve the host result first. Relax asterisk runs only within the same line. The guard mode keeps space-adjacent ASCII word, quote, link and code starts strict across run lengths. When the host allows both directions, only single stars next to wrappers or specific punctuation in Japanese modes can still require a direction change. Check both stars in `例。*「重要」*。`. Previous-star searches stop at sentence boundaries except immediately adjacent punctuation.
- Scan adjacent soft spaces directly, stopping at the line boundary and respecting `posMax`. The ASCII guard skips up to two wrappers. Keep previous-star flags local to one delimiter call. Full-source neighbor arrays added work on sparse inputs.
- For a closing wrapper, count the gap in UTF-16 units and decode the complete preceding character if its last unit lies in the 16-unit window. `test/astral-delimiters.test.js` compares 吉 and 𠮷 with 14, 15 and 16 spaces, both alone and after repeated probes.
- Register the inline attrs guard after rule reordering. In markdown-it-attrs 5.0.1 the final softbreak plus attribute-only text pattern expects a closing block. Under `parseInline` or `renderInline`, protect the isolated inline token with a temporary empty text child and remove only that object by identity. Preserve ordinary block attrs, inline-wrapper attrs, custom delimiters, filters and opt-outs.
- Exercise both attrs registration orders with `errorHandler` enabled. Check `本文\n{.note}` with block and inline rendering, plus `**例**{.note}`. HTML alone can hide a caught exception. When upgrading attrs, retest the unguarded case before removing the workaround.

## Postprocess Notes
- Postprocessing can wrap existing links and inline code in strong emphasis. In Japanese modes, code promotion checks for Japanese text outside code and link labels. Link promotion can use the label. Both preserve markdown-it's reference resolution, original labels and metadata.
- Check the current inline content for `*` before accessing children. Earlier core rules may inject a marker absent from `state.src`. The pre-scan records literal `**` in text for link or code promotion, emphasis and wrapper balance, links, code and any required Japanese context.
- Keep repairs token-only. Never reparse the segment or reconstruct a rejected reference from `env.references`. The host accounts for reference links and images against a shared expansion budget.
- Broken-ref repair requires brackets, a link pair and reference definitions. Cache reference presence on core state. Share inline facts across activation, broken-ref repair and emphasis repair.
- Tail repair tracks links outside strong emphasis during one forward scan. Both repairs require the first nonempty text after the link to immediately precede an unmatched `strong_close`.
- The two broken-ref matchers in `fastpaths.js` validate the token sequence and pass the link opening index to the corresponding rewrite. Keep the markup and nested-emphasis checks in the rewrite. Metrics distinguish an absent signature, a rejected match and a successful edit.
- Keep the fast-path names `strong-around-link` and `leading-close-then-inner-strong-before-link` synchronized with the roster fixtures. Preserve empty text tokens and metadata when moving wrappers.
- Apply broken-ref repairs only to asterisk emphasis. Preserve ambiguous underscore-heavy ranges as parsed.
- Both broken-ref patterns require an asterisk `strong_open` or `strong_close` token in the candidate range. Literal `**` alone cannot activate these repairs.
- In `mode: japanese-boundary`/`japanese-boundary-guard`, inline segments without Japanese context skip postprocess rewriting.
- Broken-segment repair still expands end range to close outstanding inline wrapper pairs (`*_open/*_close`) so unresolved collapsed refs with inline links do not leave orphan `</strong>`/`</em>` tags.
- Postprocess sanitizes unmatched `strong/em` tokens back to literal `*`/`**` text in repaired or pre-scan-flagged segments to avoid malformed HTML tags on extreme malformed inputs.
- Optional debug metrics are available via `state.env.__strongJaPostprocessMetrics` (`brokenRefFastPaths`, `tailFastPaths`, `brokenRefFlow`, `brokenRefCandidateFlow`, `brokenRefPasses`, `emphasisFixers`, `emphasisSanitize`).
- Preserve unsupported or low-confidence malformed shapes as parsed.

## Performance and token safety

- Link and code promotion read original token indexes and buffer edits in order. Only the unused tail of a shared text token can open the next span. `writeExpandedRange` writes back into the same children array and moves the suffix at most once. Promotion invalidates derived caches once after the write.
- The first broken-ref pass tries to repair a candidate immediately. Only a successful edit triggers a count of the remaining candidates. Both paths use the same range checks for markers, asterisk strong tokens and wrapper imbalance. Build prefix depths lazily for unmatched closing tokens that need earlier context. Keep fallback hooks equivalent and refresh final signals after bounded exits.
- Rebuild levels from the earliest edited index, falling back to a full rebuild when unknown. Closing tokens decrement the depth before assignment. A preceding close already has the following sibling's depth. Preserve maps where available. Range maps do not capture every source position.
- CJK controls soft break removal and punctuation spacing, including in paragraphs with emphasis. With `mditAttrs: false` outside `compatible`, strong-ja records actual soft breaks after Japanese text before a line starting with `{`. Only those breaks removed by CJK are restored. Hard breaks and line feeds decoded from `&#10;` are excluded.
- The Japanese classifier covers Hiragana, Katakana, Han and selected punctuation and fullwidth ranges. Postprocessing skips the ASCII prefix of text and inline code before applying this classifier. Check content changes, emoji, astral Han and isolated surrogates.
- Moving an emphasis opener inside a link requires balanced wrappers on both sides. Soft breaks, hard breaks and raw inline HTML stop the move. The trailing strong repair requires nested emphasis and rejects intervening strong tokens.
- Pattern-based repairs depend on the host's token structure. Compare HTML, token levels, maps, metadata, metrics and parser call counts when optimizing. Separate deterministic access counts from timing assertions.

## Tests & Bench
- Tests: `npm test`
- Full regression: `npm run test:all`
- `npm run test:readme` checks `test/readme-mode.txt`. `node example/compare-emphasis.js` checks the Markdown and HTML pairs in `example/emphasis-boundaries.md` and compares `compatible` with plain markdown-it.
- Map diagnostics: `npm run test:map` (reports structural diffs separately from map-quality regressions/improvements; pass `-- --show-structural` to inspect benign structural-only rewrites)
- Postprocess perf bench: `npm run bench:postprocess` (malformed corpus; compares mode + `postprocess` on/off).
- Postprocess release gate: `npm run test:postprocess-gate` (postprocess suites + deterministic analyzer checks in one command).
- Active fast-path lock: `node test/post-processing-fastpath.test.js` (ensures representative token-only fast paths are exercised).
- Fast-path roster lock: `node test/post-processing-fastpath-roster.test.js` (source broken-ref fast-path names must match fixture-backed keys).
- Fast-path fixture source: `test/post-processing/fastpath-cases.txt`.
- Broken-ref flow lock: `node test/post-processing-flow.test.js` (locks `brokenRefFlow` branch reasons + HTML parity/divergence expectations).
- Broken-ref helper lock: `node test/post-processing-broken-ref-helper.test.js` (locks direct helper parity between orchestrator-style hooks and fallback cache paths).
- Emphasis helper lock: `node test/post-processing-emphasis-helper.test.js` (locks direct token-contract behavior for `fixTrailingStrong` / `fixEmOuterStrongSequence` / `fixLeadingAsteriskEm` / `sanitizeEmStrongBalance`).
- Emphasis metrics lock: `node test/post-processing-emphasis-metrics.test.js` (locks representative `emphasisFixers.*` plus `emphasisSanitize.*` metrics hits through render-time postprocess flow).
- Link-helper lock: `node test/post-processing-link-helper.test.js` (checks link pairing, reference resolution, shared expansion limits, metadata and map preservation).
- Postprocess case-file tests share parser utility: `test/post-processing/case-file-utils.js` (`parseCaseSections`).
- `node test/post-processing-noop.test.js` checks marker-free paragraphs, injected inline content, reads on 200 balanced links and inspections of the last of 160 promoted links. It also counts indexed writes for dense link and code promotion and repeated emphasis repairs.
- Fail-safe matrix: `node test/post-processing.test.js` validates skip/fail-closed paths and checks no-extra-call conditions via `md.inline.parse` delta (`postprocess:true/false`).
- Compatible parity: `test/compatible-parity.test.js` asserts `mode: compatible` output equals plain `markdown-it` under the same plugin stacks used by fixtures.
- markdown-it 15 contract: `test/markdown-it-v15-contract.test.js` locks public `Token`, utility access, reference metadata, image alt, linkify, entities, and compatible-mode parity.
- Option edges: `test/options-edge.test.js` includes complex broken/tail regressions across mode+mditAttrs matrix and meta-bearing token coverage.
- Token-only progress: `node test/post-processing-progress.test.js` now measures `md.inline.parse` delta (`postprocess:true` vs `false`) rather than `MarkdownIt.prototype.parseInline`.
- Token-only progress fixtures are currently all `expect_calls=none` and act as zero-extra-call regression locks.
- Token-only progress tail fixtures include code-inline and ref-like sentinels (`tail-code-inline-guard-aggressive`, `tail-ref-like-range-guard-aggressive`).
- Postprocess-call stress probe: `npm run analyze:postprocess-calls -- --count 2500 --seed <fixed-seed>` (current target snapshot: `extra_renders=0`, `extra_calls=0`).
- Fast-path activity probe: `npm run analyze:fastpath -- --count <count> --seed <fixed-seed> --mode <mode>` (aggregates `brokenRefFastPaths`/`tailFastPaths`/`brokenRefFlow`/`brokenRefCandidateFlow`/`brokenRefPasses`/`emphasisFixers`/`emphasisSanitize`).
- Use `npm run bench:isolated -- --corpus prose --runs 12 --warmup 20 --iterations 100 --baseline ./index.js` to measure same-version variation on 160 paragraphs (10,720 UTF-16 code units). For a change comparison, point `--baseline` to the other entry point with matching host dependencies. Use `--include-off` for the additional postprocess-disabled cases.
- Workers run sequentially in alternating order for each pair. Read `paired` as the median of per-pair percentage changes and `range` as the minimum and maximum. Separate medians can give a different ratio. Check the sign across independent runs before reporting small changes.
- The `dense` corpus repeats `é**[東京](u)** ` in one paragraph. Compare it separately from `prose`, `noop`, `normal`, `malformed` and `scan`. Keep timing claims specific to the measured input.
- `npm run bench:scan` targets delimiter scanning. `node test/material/performance_compare.mjs ../../index.js 500 3` runs the legacy mixed-input benchmark.

