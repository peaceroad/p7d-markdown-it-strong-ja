# p7d-markdown-it-strong-ja

[日本語版](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/README_JA.md) · [Choosing a mode](#choosing-a-mode) · [Options](#options) · [Upgrading from 0.11.x](#migrating-from-011x) · [Examples](#examples)

`@peaceroad/markdown-it-strong-ja` helps `markdown-it` recognize `*emphasis*` and `**strong emphasis**` next to Japanese punctuation. For example, in `和食では**「だし」**が料理の土台です。` the plugin makes `「だし」` bold, including the quotation marks. `markdown-it` still handles `_` and `__`.

## Install

This ES module requires `markdown-it` `^15.2.0`.

```sh
npm install "markdown-it@^15.2.0" @peaceroad/markdown-it-strong-ja
```

## Quick Start

```js
import MarkdownIt from 'markdown-it'
import strongJa from '@peaceroad/markdown-it-strong-ja'

const text = '和食では**「だし」**が料理の土台です。'
MarkdownIt().render(text)
// <p>和食では**「だし」**が料理の土台です。</p>

const md = MarkdownIt().use(strongJa)
md.render(text)
// <p>和食では<strong>「だし」</strong>が料理の土台です。</p>
```

## Choosing a mode

Start with **`japanese`** (the default, also called `japanese-boundary-guard`). It adjusts asterisks near Japanese text and repairs some emphasis around links and inline code. If the intended span is unclear, some asterisks may remain in the output.

- **`japanese-boundary`** also allows emphasis to start with a space before an English word. The default is more conservative, including when the word is inside quotes, a link or inline code.
- **`aggressive`** applies the adjustments even without Japanese text. It can change emphasis in English-only passages.
- **`compatible`** uses the `markdown-it` emphasis rules and skips repairs, inline attribute protection and soft break restoration.

For example, the space before `English` changes how the default mode reads this sentence.

```js
const mixed = '日本語です。* English* です。'
md.renderInline(mixed)
// 日本語です。* English* です。

const boundary = MarkdownIt().use(strongJa, { mode: 'japanese-boundary' })
boundary.renderInline(mixed)
// 日本語です。<em> English</em> です。
```

If you can edit the Markdown, write `日本語です。*English* です。` to emphasize just `English` in either mode.

### Examples

See [14 examples of emphasis boundaries](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/example/emphasis-boundaries.md) for Markdown and HTML pairs covering nesting, line breaks inside links, strikethrough, code and reference labels. The explanations are in Japanese.

From the repository root, run `node example/compare-emphasis.js` to verify the examples and see which settings change the output. The [comparison guide](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/example/README.md) links to the larger sample sets. The [default mode decision](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/docs/note-mode-default.md) explains the choice of `japanese-boundary-guard`.

For more detail, see the [output comparisons](#behavior-examples) and [how the default mode works](#how-the-default-mode-works).

## Options

Only the first successful `.use(strongJa, options)` call sets the options on a parser. Create a new parser to change `mditAttrs`, `patchCorePush` or `coreRulesBeforePostprocess`. You can override `mode` and `postprocess` [for a single render](#per-render-options).

### `mode`

Defaults to `'japanese'`. See [Choosing a mode](#choosing-a-mode) for all five accepted names.

### `postprocess`

Defaults to `true`. Set it to `false` to skip repairs to the parsed tokens. The selected mode still controls how asterisks open and close emphasis. In `compatible` mode, repairs are always off. `markdown-it` resolves reference links in every mode.

### `mditAttrs`

Defaults to `true`. To use attributes, [register an attribute plugin](#using-an-attribute-plugin) separately. The default protects `renderInline()` and `parseInline()` when the last line contains only block attributes.

With either plugin order, `renderInline('本文\n{.note}')` keeps the last line as text because there is no block to receive the class. This prevents the `TypeError` that upstream `markdown-it-attrs` 5.0.1 would report to `errorHandler`. Inline attributes such as `**例**{.note}` still apply to the emphasized text.

Set `mditAttrs: false` to disable that protection and enable [soft break restoration](#soft-breaks) with CJK. In `compatible` mode, both features are off.

### `coreRulesBeforePostprocess`

Pass an array of core rule names (`string[]`, default `[]`) to move them before `strong_ja_token_postprocess`. The rules must already exist when you register strong-ja. The order changes even if `postprocess` is `false`.

**Keep `text_join` in its default position.** Moving it before postprocessing erases the distinction between escaped and literal asterisks. As a result, `\*\*[東京](u)\*\*` produces `<strong><a href="u">東京</a></strong>`. The default order gives `**<a href="u">東京</a>**`. If your stack needs the earlier join, `postprocess: false` disables this repair.

### `patchCorePush`

Defaults to `true`. With `mditAttrs: false`, this keeps soft break restoration after `cjk_breaks` even when you register the CJK plugin later.

## Per-render options

Only `mode` and `postprocess` can change for one call. Pass them as own properties of `env.__strongJaTokenOpt` to `render()` or `renderInline()`. Omitted keys and values of `undefined` keep the installed settings. With the parser from Quick Start, the next call uses the defaults again.

```js
const src = 'é**[東京](u)**é'
md.renderInline(src, { __strongJaTokenOpt: { postprocess: false } })
// é**<a href="u">東京</a>**é

md.renderInline(src)
// é<strong><a href="u">東京</a></strong>é
```

## Compatibility Notes

### Migrating from 0.11.x

- **Nested emphasis** such as `*前 *中* 後*` now renders as `<em>前 <em>中</em> 後</em>`.
- **Inside links**, strong-ja leaves valid emphasis across line breaks intact. It skips repairs that would move a marker across a break or split a span such as strikethrough.
- **`md.disable('emphasis')`** also stops strong-ja from turning `**` around links or inline code into strong emphasis.
- **Soft breaks** between Japanese text and ASCII letters or digits no longer become spaces just because the paragraph contains emphasis. See [Soft breaks](#soft-breaks) for CJK settings.
- strong-ja now preserves **trailing spaces and tabs**. `renderInline('foo ')` keeps the final space. `本文&#32;` and `本文&#9;` retain the decoded space and tab. Both attrs plugins consume one of the two spaces in `Text  {.class}`, giving `<p class="class">Text </p>`.

Consider a line break inside a link. In `[*準備\n説明*](u)` the emphasis covers both lines. In `[*準備\n*説明*](u)` only `説明` is emphasized and the first `*` stays literal. Here `\n` represents a soft break. The same distinction holds for hard breaks.

**Check block attributes when upgrading.** The [attribute plugin you register](#using-an-attribute-plugin) now determines how to read them. We recommend `@peaceroad/markdown-it-attrs` for documents containing template variables or literal braces.

For example, pass these two lines to `render()`.

```markdown
本文
{.x} text }
```

Upstream `markdown-it-attrs` 5.0.1 consumes the entire second line. Check for extra closing braces when upgrading, since the previously visible `text }` disappears.

```html
<p class="x">本文</p>
```

`@peaceroad/markdown-it-attrs` 5.0.1-p7d.2 keeps the second line as text.

```html
<p>本文
{.x} text }</p>
```

For `本文 {.a}\n**強調**`, upstream applies the class to the paragraph and the fork leaves `{.a}` in the text. With `{%` and `%}` as delimiters, both plugins accept a literal `}` in the value. Using `{%#steps title=a}b%}` as the attribute line in the ordered list below sets `id="steps"` and `title="a}b"` on the `ol`.

### Using an attribute plugin

Register either `@peaceroad/markdown-it-attrs` (the fork) or `markdown-it-attrs` (upstream). We tested 5.0.1-p7d.2 and 5.0.1 respectively. Either registration order with strong-ja works for a list ID or a start value.

```markdown
1. First item

{#steps start=8}
```

```html
<ol id="steps" start="8">
<li>First item</li>
</ol>
```

The plugins differ when emphasis continues an item on the next line.

```markdown
- e {.li-style}
*{.ul-style}*
```

The fork keeps the first group in the body because the item continues. The second group is text inside the emphasis.

```html
<ul>
<li>e {.li-style}
<em>{.ul-style}</em></li>
</ul>
```

Upstream 5.0.1 consumes `{.li-style}` on the hidden paragraph inside the tight list. The class disappears from the HTML. Each result matches the corresponding attribute plugin alone.

To style both the item and its list, put the item class at the end of the item text. To style emphasis, write the attribute after the closing asterisk.

```markdown
- *x*{.accent} {.item}
{.list}
```

```html
<ul class="list">
<li class="item"><em class="accent">x</em></li>
</ul>
```

With the default delimiters, the fork keeps `{{variable}}` on a continuation line as text. Upstream 5.0.1 can consume that line as an attribute. If you explicitly choose `{{` and `}}` as delimiters, both plugins treat `{{#steps start=8}}` as an attribute group.

### Soft breaks

When you use `@peaceroad/markdown-it-cjk-breaks-mod`, its settings control which soft breaks it removes and how much space it inserts after punctuation.

Consider `**強調** こんにちは！\nWorld`, where `\n` represents a soft break.

- The default settings preserve the newline after `！`. With `breaks: true`, markdown-it renders any remaining soft break as `<br>`.
- `either: true` joins the lines as `こんにちは！World`.
- With `either: true`, set `spaceAfterPunctuation: 'half'` for `こんにちは！ World` or `'full'` for `こんにちは！　World`.

The default punctuation set includes `！` and excludes `。`. With `either: true` and `spaceAfterPunctuation: 'half'`, CJK renders `*例*文\nabc` as `<em>例</em>文abc` and `*例*文。\nabc` as `<em>例</em>文。abc`.

With `mditAttrs: false`, strong-ja restores a soft break that CJK removed between Japanese text and a line starting with `{`, as in `日\n{.x}`. The feature is disabled in `mode: 'compatible'`. It never restores hard breaks or line feeds decoded from `&#10;`.

[CJK 0.2.2](https://github.com/peaceroad/p7d-markdown-it-cjk-breaks-mod/releases/tag/0.2.2) fixes a bug in 0.2.1 that could remove line feeds decoded from character references. With `either: true` and `normalizeSoftBreaks: true`, `renderInline('*例*文&#10;abc\n別')` returns `<em>例</em>文\nabc別`. The line feed from `&#10;` stays, and CJK removes the soft break after `abc`.

If you customize core rule order, keep `cjk_entity_newlines` before `text_join` so CJK can identify these line feeds. Leave `text_join` out of `coreRulesBeforePostprocess`.

### Supplementary Han characters and emoji

`markdown-it` 15 treats a surrogate pair next to an emphasis marker as a single Unicode code point. The `compatible` mode follows the same rules.

In Japanese modes, strong-ja recognizes Han characters such as `𠀋` (CJK Extension B) as Japanese context.

```markdown
*𠀋?*abc*
```

```html
<p><em>𠀋?</em>abc*</p>
```

An emoji alone does not trigger Japanese emphasis rules.

```markdown
*😀?*abc*
```

```html
<p>*😀?<em>abc</em></p>
```

In Japanese prose, `**😀**です` renders as `<p><strong>😀</strong>です</p>` because `です` provides the Japanese context.

## Behavior Examples

See the [README test cases](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/test/readme-mode.txt) for more inputs and outputs. To compare the results side by side, open the [link and code comparison](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/example/inline-wrapper-matrix.html) or the [mixed Japanese and English examples](https://github.com/peaceroad/p7d-markdown-it-strong-ja/blob/main/example/mixed-ja-en-stars-mode.html) from a local copy of the repository in a browser.

### Japanese quotation marks

- Input: `**「だし」**は和食の基本です。`
- `japanese` / `aggressive`: `<p><strong>「だし」</strong>は和食の基本です。</p>`
- `compatible` / `markdown-it`: `<p>**「だし」**は和食の基本です。</p>`

### Japanese and English in the same sentence

- Input: `**天ぷら。**crunch**という表現を使います。`
- `japanese` / `aggressive`: `<p><strong>天ぷら。</strong>crunch**という表現を使います。</p>`
- `compatible` / `markdown-it`: `<p>**天ぷら。<strong>crunch</strong>という表現を使います。</p>`

- Input: `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard` / `compatible`: `<p>日本語です。* English* です。</p>`

### Unmatched markers

- Input: `**[**[x](v)](u)**`
- All modes: `<p><strong>[</strong><a href="v">x</a>](u)**</p>`

- Input: ``注記では**aa`stock`***tail*です。``
- `japanese` / `compatible`: `<p>注記では**aa<code>stock</code>**<em>tail</em>です。</p>`
- The `**` markers remain visible because the intended span is ambiguous.

### Links and inline code

- Input: `説明文ではこれは**[ラーメン](url)**です。`
- `japanese` / `aggressive`: `<p>説明文ではこれは<strong><a href="url">ラーメン</a></strong>です。</p>`
- `compatible` / `markdown-it`: `<p>説明文ではこれは**<a href="url">ラーメン</a>**です。</p>`

- Input: ``注記では**aa`stock`**aaという記法を試します。``
- `japanese` / `compatible` / `markdown-it`: `<p>注記では**aa<code>stock</code>**aaという記法を試します。</p>`
- `aggressive`: `<p>注記では<strong>aa<code>stock</code></strong>aaという記法を試します。</p>`

### How `aggressive` can change English text

- Input: `broken **tail [aa**aa***Text***and*More*bb**bb](https://x.test) after`
- `japanese` / `compatible` / `markdown-it`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><em><em>and</em>More</em>bb**bb</a> after</p>`
- `aggressive`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><strong>and<em>More</em>bb</strong>bb</a> after</p>`

## How the default mode works

A *run* is a group of consecutive asterisks such as `*`, `**` or `***`. In the examples, `\n` stands for a line break.

1. In Steps 1–7, strong-ja checks whether each run can open or close emphasis, starting with the `markdown-it` result.
2. In Step 8, `markdown-it` pairs opening and closing markers.
3. In Step 9, strong-ja adjusts known patterns around links and inline code using the existing tokens.

### Step 1. Start with the `markdown-it` result

For every `*` run, strong-ja first calls the original `markdown-it` delimiter scanner. This returns the run length and whether it can open or close emphasis. Patterns that `markdown-it` already handles, including cross-line `**...**`, are built from this baseline.

- Input: `カツ**丼も\n人気**です`
- `markdown-it` / `japanese` / `compatible`: `<p>カツ<strong>丼も\n人気</strong>です</p>`

- `compatible` returns this result directly and skips Steps 2-7.
- `japanese`, `japanese-boundary`, and `japanese-boundary-guard` adjust only runs that need local help.
- `aggressive` also starts from this result and applies adjustments even without Japanese text.

### Step 2. Look for Japanese text near the run

During inline parsing, `japanese` checks for hiragana, katakana, Han characters and some fullwidth punctuation and symbols near the run. For a single `*` next to brackets or quotation marks, it may also look just outside them. If there is no Japanese context, it keeps the Step 1 result.

- Input: `**sushi.**umami**`
- Output (`japanese`): `<p>**sushi.<strong>umami</strong></p>`
- The surrounding text is English, so the standard rules apply.

- Input: `**味噌汁。**umami**`
- The Japanese full stop `。` triggers the next check.

### Step 3. Keep unambiguous opening and closing markers

If `markdown-it` has already identified a clear opening or closing marker, strong-ja keeps that decision. Spaces or punctuation can leave the direction unclear.

- Input: `*寿司*は人気です。`
- Output: `<p><em>寿司</em>は人気です。</p>`

- Input: `*味噌汁。*umai*`
- If the first `*` stays literal, the other two markers give `*味噌汁。<em>umai</em>`. The next checks determine whether to close the emphasis after `。`.

### Step 4. Look only on the current line

When checking nearby spaces or punctuation, strong-ja stops at a line break. Normal `markdown-it` pairing in Step 8 still allows emphasis across lines, as in Step 1.

- Input: `*味噌汁。\n*umai*`
- Output (`japanese`): `<p>*味噌汁。\n<em>umai</em></p>`
- The opening `*` on the first line cannot use the second line as local context.

### Step 5. Check for spaces before English words

Only `japanese-boundary-guard` (the default `japanese` mode) performs this check. When a space follows the opening asterisks and the next word starts with an ASCII word character, strong-ja keeps the stricter opening rules. It also looks inside quotes, brackets and inline code. This applies to runs of any length.

- Input: `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard`: `<p>日本語です。* English* です。</p>`

- Input: ``和食では* `umami`*を使う。``
- `japanese-boundary`: `<p>和食では<em> <code>umami</code></em>を使う。</p>`
- `japanese-boundary-guard`: `<p>和食では* <code>umami</code>*を使う。</p>`

### Step 6. Check the direction of a single `*`

In `japanese-boundary` and `japanese-boundary-guard`, a single `*` can change direction based on the previous single `*` on the same line and any Japanese text between them.

- Input: `*味噌汁。*umai*`
- `japanese` / `aggressive`: `<p><em>味噌汁。</em>umai*</p>`
- `compatible` / `markdown-it`: `<p>*味噌汁。<em>umai</em></p>`

The search for a previous single `*` stops at sentence punctuation (`。`, `！`, `？`, `.`, `!`, `?`, `‼`, `⁇`, `⁈`, `⁉`) unless it is immediately next to the current marker.

### Step 7. Skip the single-asterisk check for longer runs

Runs of `**` and longer still use Steps 1–5. Looking back for a single `*` in these cases could change how unrelated markers pair up.

- Input: `**味噌汁。**umami**という表現を使います。`
- `japanese`: `<p><strong>味噌汁。</strong>umami**という表現を使います。</p>`
- `compatible`: `<p>**味噌汁。<strong>umami</strong>という表現を使います。</p>`

### Step 8. Pair markers and keep unmatched asterisks as text

After each run has its opener/closer candidates, the normal `markdown-it` inline pipeline pairs them and emits `em_*` / `strong_*` tokens. Markers that cannot be paired safely remain literal text.

- Input: `**[**[x](v)](u)**`
- Output: `<p><strong>[</strong><a href="v">x</a>](u)**</p>`

### Step 9. Repair known emphasis patterns

After inline parsing, the `strong_ja_token_postprocess` core rule adjusts emphasis tokens in recognized patterns, including spans around links and inline code. It works directly on the token stream and updates nesting levels from the first changed token.

#### Step 9-1: Links, reference labels and inline code

##### 9-1A: Collapsed reference matching (`[label][]`)

`markdown-it` resolves links and images during inline parsing. It includes emphasis markers in reference labels and distinguishes ordinary spaces from ideographic spaces and nonbreaking spaces. Unresolved references remain as parsed, including when the document reaches the shared URL and title expansion limit.

The asterisks are missing from the definition, so the label does not match.

```markdown
献立は「[**寿司**][]」です。

[寿司]: https://example.com/
```

```html
<p>献立は「[<strong>寿司</strong>][]」です。</p>
```

Including the asterisks in the definition makes the label match.

```markdown
献立は「[**寿司**][]」です。

[**寿司**]: https://example.com/
```

```html
<p>献立は「<a href="https://example.com/"><strong>寿司</strong></a>」です。</p>
```

##### 9-1B: Inline link handling (`[text](url)`)

An inline link keeps its own label and destination. For example, in `[**注意**] [詳細](u)` the link text remains `詳細` even if the document contains other reference definitions.

- Input: `メニューではmenu**[ramen](url)**と書きます。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`
- `aggressive`: `<p>メニューではmenu<strong><a href="url">ramen</a></strong>と書きます。</p>`
- `compatible` / `markdown-it`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`

- Input: `説明文ではこれは**[寿司](url)**です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>説明文ではこれは<strong><a href="url">寿司</a></strong>です。</p>`
- `compatible` / `markdown-it`: `<p>説明文ではこれは**<a href="url">寿司</a>**です。</p>`

##### 9-1C: Inline code / symbol wrapper handling

In Japanese modes, when literal `**` markers remain around code, the repair checks for Japanese prose in the same inline block. It excludes code contents and link labels from that check.

- ``é**`東京`**é`` gives `é**<code>東京</code>**é` because only the code contains Japanese.
- ``例 é**`Tokyo`**é`` gives `例 é<strong><code>Tokyo</code></strong>é`. Adding a separate `[a](u)` before or after the example leaves that emphasis intact.

Existing emphasis from markdown-it is preserved. `aggressive` skips the language check. Both `compatible` and `postprocess: false` skip this repair.

- Input: ``昼食は**`code`**の話です。``
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>昼食は<strong><code>code</code></strong>の話です。</p>`
- `compatible` / `markdown-it`: `<p>昼食は**<code>code</code>**の話です。</p>`

- Input: ``注記では**aa`stock`**aaという記法を試します。``
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `compatible` / `markdown-it`: `<p>注記では**aa<code>stock</code>**aaという記法を試します。</p>`
- `aggressive`: `<p>注記では<strong>aa<code>stock</code></strong>aaという記法を試します。</p>`

- Input: `お店の場所は**{}()**です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>お店の場所は<strong>{}()</strong>です。</p>`
- `compatible` / `markdown-it`: `<p>お店の場所は**{}()**です。</p>`

#### Step 9-2: When postprocessing runs

Postprocessing runs when `postprocess` is `true` (the default) and both `emphasis` rules in `markdown-it` are enabled. Calling `md.disable('emphasis')` also disables these repairs.

- The Japanese modes require Japanese context. For a link, its label can supply that context. For code, the check looks for Japanese prose outside code and links.
- `aggressive` skips the language check.
- `compatible` skips postprocessing.

With `postprocess: false`, the selected mode still controls delimiter scanning. For example, `これは**「例」**です。` still emphasizes `「例」` in the default mode, while `é**[東京](u)**é` keeps its literal asterisks.

#### Step 9-3: Where a repair stops

In a link label, the repair can move the start of emphasis to an earlier literal `*` on the same line. It stops at a soft or hard break and preserves the nesting of other elements such as strikethrough. An emphasis span that `markdown-it` has already paired across a break can still span both lines.

The repair uses the existing links and preserves their labels and destinations. It never reparses the inline source or looks up an unresolved reference a second time.

## Runtime requirements

The examples were checked with `markdown-it` 15.2.1.

strong-ja uses the public `MarkdownIt.Token` class and the active parser's `md.utils`. It also reads `ruler.__rules__` and patches `scanDelims` once per inline state prototype. Changes to these internals may require an update.
