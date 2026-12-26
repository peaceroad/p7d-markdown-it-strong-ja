# p7d-markdown-it-strong-ja

[English](README.md) · [モードの選び方](#モードの選び方) · [オプション](#オプション) · [0.11 系からの移行](#011-系から移行するときの注意点) · [作例](#書き方と出力を比較する)

`@peaceroad/markdown-it-strong-ja` は、かぎ括弧や句読点の前後でも `*` と `**` で強調できるように `markdown-it` を拡張します。たとえば、`和食では**「だし」**が料理の土台です。` の「だし」をかぎ括弧ごと太字にできます。`_` と `__` の処理は `markdown-it` に任せます。

## インストール

このプラグインは ES モジュールです。`markdown-it` の `^15.2.0` が必要です。

```sh
npm install "markdown-it@^15.2.0" @peaceroad/markdown-it-strong-ja
```

## クイックスタート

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

## モードの選び方

日本語の文章には既定の **`japanese`**（`japanese-boundary-guard` と同じ動作）をおすすめします。日本語の近くで `*` の開閉を調整し、リンクやインラインコードを囲む強調も補正します。強調の範囲が曖昧な場合は、記号が本文に残ることがあります。

- **`japanese-boundary`** は、英単語の前の空白も含めて強調したいときに使います。既定では、空白の後に英単語が続くと変換を控えます。引用符、リンク、コードの内側も確認します。
- **`aggressive`** は、日本語がない箇所でも補正します。英語だけの文章でも強調の範囲が変わることがあります。
- **`compatible`** は、`markdown-it` の強調判定を使います。強調の後処理、インライン属性の保護、改行の復元を行いません。

たとえば、`English` の前に空白があると、次のように結果が変わります。

```js
const mixed = '日本語です。* English* です。'
md.renderInline(mixed)
// 日本語です。* English* です。

const boundary = MarkdownIt().use(strongJa, { mode: 'japanese-boundary' })
boundary.renderInline(mixed)
// 日本語です。<em> English</em> です。
```

原稿を直せるなら、`日本語です。*English* です。` と書くと、どちらのモードでも `English` だけが強調されます。

### 書き方と出力を比較する

[強調の範囲を確かめる14の作例](example/emphasis-boundaries.md)では、入れ子、リンク内の改行、取り消し線、インラインコード、参照リンクについて、入力と出力 HTML を並べています。

リポジトリのルートで `node example/compare-emphasis.js` を実行すると、作例の出力を検証し、設定によって結果が変わる箇所を確認できます。[比較資料の一覧](example/README.md)と[既定モードの選定理由](docs/note-mode-default.md)も参照してください。

このページの後半でも、[入力と出力の比較](#入力と出力の比較)と[既定モードで強調の範囲が決まるまで](#既定モードで強調の範囲が決まるまで)を解説しています。

## オプション

設定は、パーサーごとに最初に成功した `.use(strongJa, options)` で決まります。再度呼んでも登録内容は変わりません。

`mditAttrs`、`patchCorePush`、`coreRulesBeforePostprocess` を変更する場合は、新しいパーサーを作成してください。`mode` と `postprocess` は[呼び出しごとに変更](#呼び出しごとに設定を変える)できます。

### `mode`

既定値は `'japanese'` です。指定できる5つの名前と使い分けは[モードの選び方](#モードの選び方)を参照してください。

### `postprocess`

既定値は `true` です。`false` にすると、解析後のトークンを使った補正を止めます。解析時の `*` の開閉判定には引き続き選択したモードを使います。`compatible` では、この設定にかかわらず補正を行いません。参照リンクの解決は、どのモードでも `markdown-it` が行います。

### `mditAttrs`

既定値は `true` です。属性を使うには、別途[属性プラグインを登録](#属性プラグインとの併用)してください。既定では、最終行にブロック用の属性だけがあるときに `renderInline()` と `parseInline()` で起きる例外を防ぎます。

たとえば `renderInline('本文\n{.note}')` にはクラスを付ける段落がないため、末尾の `{.note}` は文字列として残ります。これにより、どちらの登録順でも上流版 `markdown-it-attrs` 5.0.1 が `errorHandler` に通知する `TypeError` を防げます。`**例**{.note}` のように強調の直後に書いた属性は、強調に付きます。

`mditAttrs: false` にすると、この保護を無効にし、CJK との併用時に[通常の改行を復元する処理](#通常の改行と空白)を有効にします。`compatible` では両方とも無効です。

### `coreRulesBeforePostprocess`

`strong_ja_token_postprocess` より前に移動するコアルールの名前を、文字列の配列（`string[]`、既定値は `[]`）で指定します。対象は strong-ja の登録時点ですでに存在するルールです。`postprocess: false` でも順序は変わります。

**`text_join` は既定の位置に置いてください。** これを先に動かすと、エスケープした星印と本文の星印を区別する情報が失われ、`\*\*[東京](u)\*\*` が `<strong><a href="u">東京</a></strong>` になります。既定の順序では `**<a href="u">東京</a>**` です。順序を変える必要がある場合、`postprocess: false` でこの補正を止められます。

### `patchCorePush`

既定値は `true` です。`mditAttrs: false` のときに CJK プラグインを後から登録しても、改行を復元する処理が `cjk_breaks` の後で動くようにします。

## 呼び出しごとに設定を変える

`render()` と `renderInline()` の第2引数で、`env.__strongJaTokenOpt` に `mode` と `postprocess` を指定できます。オブジェクト自身に定義された値だけを読み取り、省略した項目や `undefined` の項目は登録時の設定を使います。

クイックスタートの `md` で、最初の呼び出しだけ後処理を止めてみます。

```js
const src = 'é**[東京](u)**é'
md.renderInline(src, { __strongJaTokenOpt: { postprocess: false } })
// é**<a href="u">東京</a>**é

md.renderInline(src)
// é<strong><a href="u">東京</a></strong>é
```

## 互換性メモ

### 0.11 系から移行するときの注意点

- **強調の入れ子**を保ちます。`*前 *中* 後*` は `<em>前 <em>中</em> 後</em>` になります。
- **リンク内の強調**が改行をまたいで成立していれば、そのまま保ちます。強調の開始位置を動かす補正では、改行を越えたり、取り消し線などの範囲と交差したりする移動を見送ります。
- **`md.disable('emphasis')`** を指定すると、リンクやコードを囲む `**` も記号のまま残ります。
- **通常の改行**が和文と英数字の間にあるとき、強調を含む段落でも半角空白に置き換えなくなりました。CJK との併用時の設定は[通常の改行と空白](#通常の改行と空白)を参照してください。
- **末尾の空白とタブ**を残します。`renderInline('foo ')` は末尾の半角空白を保ち、`本文&#32;` と `本文&#9;` の末尾にもそれぞれ空白とタブが残ります。どちらの属性プラグインでも、`Text  {.class}` の属性直前にある半角空白2個のうち1個が残り、`<p class="class">Text </p>` になります。

リンク内の改行を例にとると、`[*準備\n説明*](u)` は改行を含めて強調されます。`[*準備\n*説明*](u)` では「説明」だけが強調され、先頭の `*` は文字として残ります。ここで `\n` は通常の改行を表します。強制改行でも同じ結果になります。

**ブロック属性を使う場合は、移行時に出力を確認してください。** 属性の解釈は[登録した属性プラグイン](#属性プラグインとの併用)に従います。テンプレートの変数や本文中の波括弧をそのまま表示したい場合は、`@peaceroad/markdown-it-attrs` を推奨します。

たとえば、次の2行を `render()` に渡します。

```markdown
本文
{.x} text }
```

上流版 5.0.1 は2行目全体を属性として取り込みます。旧版の strong-ja で表示されていた `text }` も消えるため、移行時には余分な `}` を含む行を確認してください。

```html
<p class="x">本文</p>
```

改良版の `@peaceroad/markdown-it-attrs` 5.0.1-p7d.2 では、2行目が本文に残ります。

```html
<p>本文
{.x} text }</p>
```

`本文 {.a}\n**強調**` でも、上流版は段落にクラスを付け、改良版は `{.a}` を本文に残します。区切り文字を `{%` と `%}` にした場合は、値に `}` を含む `{%#steps title=a}b%}` を次節の番号付きリストの属性行に書くと、どちらの版でも `ol` に `id="steps"` と `title="a}b"` が付きます。

### 属性プラグインとの併用

開発時のテストには `@peaceroad/markdown-it-attrs` 5.0.1-p7d.2 を使い、上流版の `markdown-it-attrs` 5.0.1 でも互換性を確認しています。利用する際はどちらか一方を登録してください。リストの ID や開始番号は、strong-ja と属性プラグインのどちらを先に登録しても指定できます。

```markdown
1. 最初の項目

{#steps start=8}
```

```html
<ol id="steps" start="8">
<li>最初の項目</li>
</ol>
```

リスト項目の次の行に強調が続くと、属性プラグインによって出力が異なります。

```markdown
- e {.li-style}
*{.ul-style}*
```

`@peaceroad/markdown-it-attrs` では、次の行にも本文が続くため、最初の `{.li-style}` は文字列として残ります。2つ目の `{.ul-style}` も強調の内側にあるため、そのまま表示されます。

```html
<ul>
<li>e {.li-style}
<em>{.ul-style}</em></li>
</ul>
```

上流版 5.0.1 では、`{.li-style}` は項目内の段落に付きます。この例では段落の `<p>` が省略されるため、HTML にクラスは現れません。どちらの結果も、同じ属性プラグインを単独で使った場合と一致します。

項目にクラスを付けるには本文の末尾に、リスト全体に付けるにはその次の行に属性を書きます。強調に付ける属性は、閉じるアスタリスクの直後に書きます。

```markdown
- *x*{.accent} {.item}
{.list}
```

```html
<ul class="list">
<li class="item"><em class="accent">x</em></li>
</ul>
```

既定の区切り文字を使うと、`@peaceroad/markdown-it-attrs` では本文の次の行に書いた `{{変数}}` が文字列として残ります。上流版 5.0.1 では、この行が属性として取り込まれることがあります。区切り文字に `{{` と `}}` を指定した場合は、どちらも `{{#steps start=8}}` を属性として扱います。

### 通常の改行と空白

`@peaceroad/markdown-it-cjk-breaks-mod` を併用する場合、改行を取り除くかどうかと句読点の後の空白幅は、そのプラグインの設定に従います。

たとえば、`**強調** こんにちは！\nWorld` の `\n` を通常の改行とすると、出力は次のように変わります。

- 既定では「！」の後に改行が残ります。`markdown-it` の `breaks: true` を指定すると、残った改行が `<br>` になります。
- `either: true` では `こんにちは！World` と続きます。
- `either: true` に `spaceAfterPunctuation: 'half'` を加えると `こんにちは！ World`、`'full'` を加えると `こんにちは！　World` になります。

既定では「！」が空白挿入の対象に含まれ、「。」は対象外です。`either: true` と `spaceAfterPunctuation: 'half'` を併用しても、`*例*文\nabc` は `<em>例</em>文abc`、`*例*文。\nabc` は `<em>例</em>文。abc` になります。

`mditAttrs: false` の場合は、`日\n{.x}` のように和文の後で `{` から始まる行の直前にあった通常の改行を、CJK が削除したときに復元します。`mode: 'compatible'` では復元しません。強制改行や文字参照 `&#10;` が表す改行は復元の対象外です。

[CJK 0.2.2](https://github.com/peaceroad/p7d-markdown-it-cjk-breaks-mod/releases/tag/0.2.2) では、0.2.1 で文字参照による改行まで消えてしまう問題を修正しました。`either: true` と `normalizeSoftBreaks: true` を指定すると、`renderInline('*例*文&#10;abc\n別')` の結果は `<em>例</em>文\nabc別` になります。`&#10;` による改行は残り、`abc` の後の通常の改行だけが消えます。

コアルールの順序を変更するときは、CJK が文字参照による改行を識別できるように、`cjk_entity_newlines` を `text_join` より前に置いてください。`coreRulesBeforePostprocess` には `text_join` を指定しないでください。

### 補助平面の漢字と絵文字

`markdown-it` 15 は、強調記号の前後にあるサロゲートペアを1つの Unicode コードポイントとして扱います。`compatible` はこの判定に従います。

日本語向けのモードでは、`𠀋` のような補助平面の漢字（CJK 統合漢字拡張 B など）も日本語として扱います。

```markdown
*𠀋?*abc*
```

```html
<p><em>𠀋?</em>abc*</p>
```

絵文字だけでは、日本語向けの補正は働きません。

```markdown
*😀?*abc*
```

```html
<p>*😀?<em>abc</em></p>
```

`**😀**です` のように周囲に日本語があると、絵文字を強調して `<p><strong>😀</strong>です</p>` になります。

## 入力と出力の比較

[README のテストケース](test/readme-mode.txt)には、ほかの入出力例もあります。手元のリポジトリにある[リンクとコードの境界の比較](example/inline-wrapper-matrix.html)や[日英混在文の比較](example/mixed-ja-en-stars-mode.html)をブラウザーで開くと、モード別の出力を並べて確認できます。

### かぎ括弧を含む強調

- 入力 `**「だし」**は和食の基本です。`
- `japanese` / `aggressive`: `<p><strong>「だし」</strong>は和食の基本です。</p>`
- `compatible` / `markdown-it`: `<p>**「だし」**は和食の基本です。</p>`

### 日本語と英語が混在する文

- 入力 `**天ぷら。**crunch**という表現を使います。`
- `japanese` / `aggressive`: `<p><strong>天ぷら。</strong>crunch**という表現を使います。</p>`
- `compatible` / `markdown-it`: `<p>**天ぷら。<strong>crunch</strong>という表現を使います。</p>`

- 入力 `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard` / `compatible`: `<p>日本語です。* English* です。</p>`

### 対にならない強調記号

- 入力 `**[**[x](v)](u)**`
- 全モード: `<p><strong>[</strong><a href="v">x</a>](u)**</p>`

- 入力 ``注記では**aa`stock`***tail*です。``
- `japanese` / `compatible`: `<p>注記では**aa<code>stock</code>**<em>tail</em>です。</p>`
- 強調の範囲が曖昧なため、`**` は文字として残ります。

### リンクやインラインコードを囲む強調

- 入力 `説明文ではこれは**[ラーメン](url)**です。`
- `japanese` / `aggressive`: `<p>説明文ではこれは<strong><a href="url">ラーメン</a></strong>です。</p>`
- `compatible` / `markdown-it`: `<p>説明文ではこれは**<a href="url">ラーメン</a>**です。</p>`

- 入力 ``注記では**aa`stock`**aaという記法を試します。``
- `japanese` / `compatible` / `markdown-it`: `<p>注記では**aa<code>stock</code>**aaという記法を試します。</p>`
- `aggressive`: `<p>注記では<strong>aa<code>stock</code></strong>aaという記法を試します。</p>`

### `aggressive` で英語だけの文の出力が変わる例

- 入力 `broken **tail [aa**aa***Text***and*More*bb**bb](https://x.test) after`
- `japanese` / `compatible` / `markdown-it`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><em><em>and</em>More</em>bb**bb</a> after</p>`
- `aggressive`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><strong>and<em>More</em>bb</strong>bb</a> after</p>`

## 既定モードで強調の範囲が決まるまで

以下では、`*`、`**`、`***` など、連続する星印のまとまりを「ラン」と呼びます。例中の `\n` は改行を表します。

1. **区切り文字の判定（Step 1〜7）** では、連続する `*` ごとに `markdown-it` の判定を取得し、必要な箇所だけ日本語向けに調整します。
2. **強調トークンの生成（Step 8）** では、通常のインライン処理で開き側と閉じ側を対にします。
3. **トークンの後処理（Step 9）** では、リンクやインラインコードの周囲で既知のパターンに合う強調を補正します。

### Step 1. `markdown-it` の判定を確認する

まず `markdown-it` に、ランの長さと、強調の開始位置や終了位置に使えるかどうかを問い合わせます。改行をまたぐ `**...**` も、この判定で強調できる場合があります。

- 入力 `カツ**丼も\n人気**です`
- `markdown-it` / `japanese` / `compatible`: `<p>カツ<strong>丼も\n人気</strong>です</p>`

- `compatible` はこの判定をそのまま使い、Step 2〜7 を省略します。
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` は、この判定を基準に必要なランだけを調整します。
- `aggressive` も同じ基準から始めますが、日本語文脈による絞り込みをせず、より広く調整します。

### Step 2. ランの前後に日本語があるかを調べる

`japanese` は、ランの前後にひらがな、カタカナ、漢字、全角の句読点や一部の記号があるかを調べます。単独の `*` が括弧や引用符に接しているときは、そのすぐ外側も確認することがあります。近くに日本語がなければ Step 1 の判定を使います。

- 入力 `**sushi.**umami**`
- `japanese`: `<p>**sushi.<strong>umami</strong></p>`
- 前後が英語なので、`markdown-it` の判定をそのまま使います。

- 入力 `**味噌汁。**umami**`
- 星印に句点の `。` が隣接しているため、次の判定に進みます。

### Step 3. 開始と終了が明らかな場合は判定を保つ

`markdown-it` の判定で強調の開始位置や終了位置が明らかな場合は、その結果を優先します。空白や句読点のために判定できなかった箇所などを補います。

- 入力 `*寿司*は人気です。`
- 出力 `<p><em>寿司</em>は人気です。</p>`

- 入力 `*味噌汁。*umai*`
- 先頭の `*` が文字として残ると、後ろの2つが対になって `*味噌汁。<em>umai</em>` になります。次の手順で「味噌汁。」の直後で強調を閉じられるかを調べます。

### Step 4. 前後の文字を調べる範囲を同じ行に限る

空白や括弧の外側を調べるときも、改行に達したら止めます。Step 8 で `markdown-it` が開き側と閉じ側を対にするときには、Step 1 の例のように、強調が改行をまたぐことがあります。

- 入力 `*味噌汁。\n*umai*`
- `japanese`: `<p>*味噌汁。\n<em>umai</em></p>`
- 1行目の `*` の判定には、2行目の文字を使いません。

- 入力 `*味噌汁。*umai*`
- 同じ行に日本語と英語があるため、Step 6 で単独の `*` の向きを確認します。

### Step 5. 空白の後に英単語が続くかを調べる

既定の `japanese`（`japanese-boundary-guard`）だけで行う判定です。星印の直後に空白があり、続く語が ASCII の英数字などで始まるときは、強調を開始する条件を緩めません。引用符、括弧、コード記号の内側も確認します。この判定は星印の数にかかわらず適用します。

- 入力 `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard`: `<p>日本語です。* English* です。</p>`

- 入力 ``和食では* `umami`*を使う。``
- `japanese-boundary`: `<p>和食では<em> <code>umami</code></em>を使う。</p>`
- `japanese-boundary-guard`: `<p>和食では* <code>umami</code>*を使う。</p>`

### Step 6. 単独の `*` が開始と終了のどちらを表すかを確認する

単独の `*` では、開始と終了の取り違えを防ぐため、同じ行の直前の単独の `*` と、そこから現在位置までの日本語の有無も確認します。この補正は `japanese-boundary` と `japanese-boundary-guard`（別名 `japanese`）で有効です。

- 入力 `*味噌汁。*umai*`
- `japanese` / `aggressive`: `<p><em>味噌汁。</em>umai*</p>`
- `compatible` / `markdown-it`: `<p>*味噌汁。<em>umai</em></p>`

- 入力 `**味噌汁。**umami**`
- これは単一 `*` ではないため、Step 6 の補正対象外です。

直前の単独の `*` を探すときは、文末記号（`。`、`！`、`？`、`.`、`!`、`?`、`‼`、`⁇`、`⁈`、`⁉`）で止まります。ただし、現在の `*` に隣接する記号は除きます。
これにより、前の文で閉じ忘れた `*` が次の文の判定に及ぼす影響を抑えます。

### Step 7. `**` 以上では単独の `*` を探さない

`**` や `***` などでも Step 1〜5 の判定は使います。Step 6 の探索を複数の星印にまで広げると、ほかの強調の範囲も変わりやすくなるため、この探索は単独の `*` に限ります。

- 入力 `**味噌汁。**umami**という表現を使います。`
- `japanese`: `<p><strong>味噌汁。</strong>umami**という表現を使います。</p>`
- `compatible`: `<p>**味噌汁。<strong>umami</strong>という表現を使います。</p>`

### Step 8. 対にならない記号は文字として残す

`markdown-it` のインライン処理が開始と終了の候補を対にして、`em_open` と `em_close`、`strong_open` と `strong_close` を作ります。対を作れない記号は、文字として残ります。

- 入力 `**[**[x](v)](u)**`
- 出力 `<p><strong>[</strong><a href="v">x</a>](u)**</p>`

### Step 9. 既知のパターンに沿って強調を補正する

インライン解析後に、`strong_ja_token_postprocess` ルールがリンクやインラインコードの周囲などで、既知のパターンに合う強調を補正します。生成済みのトークン列を直接編集し、変更した最初のトークンから入れ子の深さを再計算します。

#### Step 9-1: リンク、参照ラベル、インラインコードの扱い

##### 9-1A: `[label][]` の照合

参照リンクと参照画像は、インライン解析時に `markdown-it` が解決します。ラベルの照合では強調記号も文字列に含め、半角スペースと全角スペース、ノーブレークスペースを区別します。ラベルが一致しなかった場合や、文書全体で URL とタイトルの展開量が上限に達した場合も、後処理では元の解析結果を保ちます。

参照定義に星印がないため、次の例ではラベルが一致しません。

```markdown
献立は「[**寿司**][]」です。

[寿司]: https://example.com/
```

```html
<p>献立は「[<strong>寿司</strong>][]」です。</p>
```

参照定義にも星印を含めると、ラベルが一致します。

```markdown
献立は「[**寿司**][]」です。

[**寿司**]: https://example.com/
```

```html
<p>献立は「<a href="https://example.com/"><strong>寿司</strong></a>」です。</p>
```

##### 9-1B: インラインリンク（`[text](url)`）の扱い

インラインリンクの表示文字とリンク先はそのまま保ちます。たとえば、`[**注意**] [詳細](u)` のリンクの表示文字は、文書の別の場所に参照定義があっても「詳細」です。

- 入力 `メニューではmenu**[ramen](url)**と書きます。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`
- `aggressive`: `<p>メニューではmenu<strong><a href="url">ramen</a></strong>と書きます。</p>`
- `compatible` / `markdown-it`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`

- 入力 `説明文ではこれは**[寿司](url)**です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>説明文ではこれは<strong><a href="url">寿司</a></strong>です。</p>`
- `compatible` / `markdown-it`: `<p>説明文ではこれは**<a href="url">寿司</a>**です。</p>`

##### 9-1C: インラインコード / 記号列の扱い

日本語モードの後処理では、コードを囲む `**` が文字として残ったときに、同じ段落などの本文に日本語があるかを確認します。コードの中身とリンクのラベルは、この判定から外します。

- ``é**`東京`**é`` は、コードの外に日本語がないため `é**<code>東京</code>**é` になります。
- ``例 é**`Tokyo`**é`` は `例 é<strong><code>Tokyo</code></strong>é` になります。前後に独立したリンク `[a](u)` を加えても、この強調は変わりません。

`markdown-it` がすでに解釈した強調は維持します。`aggressive` では日本語の有無を問いません。`compatible` と `postprocess: false` ではこの補正を行いません。

- 入力 ``昼食は**`code`**の話です。``
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>昼食は<strong><code>code</code></strong>の話です。</p>`
- `compatible` / `markdown-it`: `<p>昼食は**<code>code</code>**の話です。</p>`

- 入力 ``注記では**aa`stock`**aaという記法を試します。``
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `compatible` / `markdown-it`: `<p>注記では**aa<code>stock</code>**aaという記法を試します。</p>`
- `aggressive`: `<p>注記では<strong>aa<code>stock</code></strong>aaという記法を試します。</p>`

- 入力 `お店の場所は**{}()**です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>お店の場所は<strong>{}()</strong>です。</p>`
- `compatible` / `markdown-it`: `<p>お店の場所は**{}()**です。</p>`

#### Step 9-2: 後処理が動く条件

後処理は `postprocess` が `true`（既定）で、`markdown-it` の二つの `emphasis` ルールがともに有効なときに動きます。`md.disable('emphasis')` を呼ぶと、strong-ja の強調補正も止まります。

- 日本語向けの各モードでは、日本語の文脈が必要です。リンクを強調するときはラベルの日本語も判定に使えます。コードを強調するときは、コードやリンクの外にある本文を調べます。
- `aggressive` では、日本語の有無を問いません。
- `compatible` では、後処理を行いません。

`postprocess: false` でも、各モードの開閉判定は有効です。たとえば既定のモードでは、`これは**「例」**です。` の「例」はかぎ括弧ごと強調されます。`é**[東京](u)**é` ではリンクの前後に `**` が残ります。

#### Step 9-3: 補正する範囲

リンク内に文字として残った `*` があるとき、後処理で同じ行にあるその `*` まで強調の開始位置を戻すことがあります。通常の改行や強制改行を越えたり、取り消し線などの範囲と交差したりする移動は行いません。`markdown-it` が改行をまたいで対にした強調は、そのまま両方の行にわたります。

後処理は、すでに成立しているリンクのラベルとリンク先を保ちます。元の Markdown の再解析や、未解決の参照ラベルの再照合は行いません。

## 実行環境

作例は `markdown-it` 15.2.1 で確認しました。

トークンの生成には公開 API の `MarkdownIt.Token` を、空白の判定には実行中のパーサーの `md.utils` を使います。ルールの確認には `ruler.__rules__` を参照し、インライン解析用の状態オブジェクトのプロトタイプごとに一度だけ `scanDelims` を拡張します。これらの内部実装が変わった場合には対応が必要になることがあります。
