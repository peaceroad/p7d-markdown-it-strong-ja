# p7d-markdown-it-strong-ja

`@peaceroad/markdown-it-strong-ja` は、日本語テキストにおける `*` / `**` 強調の扱いを拡張しつつ、通常の Markdown 挙動を可能な限り `markdown-it` に近づけるための `markdown-it` プラグインです。

## インストール

```bash
npm i markdown-it @peaceroad/markdown-it-strong-ja
```

## クイックスタート

```js
import MarkdownIt from 'markdown-it'
import strongJa from '@peaceroad/markdown-it-strong-ja'

const md = MarkdownIt().use(strongJa)

md.render('和食では**「だし」**が料理の土台です。')
// <p>和食では<strong>「だし」</strong>が料理の土台です。</p>
```

## 対象範囲とモード

このプラグインは、アスタリスク系の `*` / `**` 強調記号を主対象にした拡張です。`markdown-it` のインライン仕様全体を置き換えるものではなく、強調が崩れやすい場面だけを補助する設計になっています。入力が大きく壊れている場合は、無理にタグを作らず、文字を残して HTML の破綻を避けます。

`_` / `__`（アンダースコア強調）は意図的に plain `markdown-it` 側へ委譲しています。strong-ja は `_` ランに独自の「開き/閉じ判定」補助を追加せず、`_` が多い壊れ入力は安全側（無理に再構成しない）で保守的に扱います。

モードは「どこまで積極的に補助するか」を選ぶための設定です。通常は `japanese` を使い、`markdown-it` と同じ挙動を優先したいときは `compatible`、先頭側の強調を積極的に拾いたいときだけ `aggressive` を選ぶと運用しやすくなります。

- `japanese` (default): `japanese-boundary-guard` のエイリアスです。日英混在文ではこの指定を推奨します。
- `japanese-boundary`: `markdown-it` 判定を土台にしつつ、日本語文脈がある `*` 近傍だけを局所的に補助するモードです。space-leading ASCII の抑制ガードは入れません。リンク/参照リンクの postprocess 補正は有効です。ねらいは日本語補助（保守的）です。
- `japanese-boundary-guard`: `japanese-boundary` を土台に、`* English*`、`** "English"**`、`*** [English](u)***` のような「半角スペース隣接 + ASCII 開始」パターンを抑制するガードを追加したモードです。このガードは `*` の本数に依存せず（`*` 以上のランで一貫して）適用されます。リンク/参照リンクの postprocess 補正は有効です。ねらいは日本語補助+混在文安全寄りです。
- `aggressive`: `markdown-it` 判定よりも先頭側を拾う方向に寄せるモードです。日本語文脈の局所補助とリンク/参照リンクの postprocess 補正は有効です。ねらいは回復量最大です。
- `compatible`: `markdown-it` の強調記号の開閉判定をそのまま使います。strong-ja 独自の強調補助は無効で、postprocess 補正も実行しません。同一プラグイン構成で plain `markdown-it` と同じ出力を維持します。

`japanese-boundary-guard` を default にしているのは、入力者の意図を完全に推測できるからではなく、曖昧な space-leading ASCII を強調へ変換しない安全側の方針によるものです。`* English*` や `* \`umami\`*` を意図的な記法として運用する場合は、`japanese-boundary` を明示してください。

### `japanese-boundary` / `japanese-boundary-guard` で共通して適用されること

次は両モードで共通です（`japanese` は `japanese-boundary-guard` のエイリアス）。

- `markdown-it` を土台にした baseline-first 判定
- 日本語文脈がある場合だけ行う局所補助（同一行近傍のみ）
- 単一 `*` の向き補正（壊れやすい入力での opener/closer 反転抑制）
- リンク/参照リンク近傍を「トークンだけ」で整える後処理（`compatible` を除く）
- 低信頼区間は無理に変換しない安全側の挙動（壊すより残す）

共通挙動の代表例:

- Input: `*味噌汁。*umai*`
- `japanese-boundary` / `japanese-boundary-guard`: `<p><em>味噌汁。</em>umai*</p>`

- Input: `説明文ではこれは**[寿司](url)**です。`
- `japanese-boundary` / `japanese-boundary-guard`: `<p>説明文ではこれは<strong><a href="url">寿司</a></strong>です。</p>`

### `japanese-boundary-guard` だけで追加されること

`japanese-boundary-guard` は、日英混在で過変換が起きやすい並びに追加ガードを入れます。

- 対象: 半角スペース隣接 + ASCII 開始の区間（通常文字列 / 引用 / リンク / コード記法）
- 目的: `* English*` や `* \`English\`*` のような違和感のある変換を抑える
- 適用: `*` の本数に依存せず一貫適用（`*`, `**`, `***` ...）

差分の代表例:

- Input: `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard`: `<p>日本語です。* English* です。</p>`

- Input: `和食では* \`umami\`*を使う。`
- `japanese-boundary`: `<p>和食では<em> <code>umami</code></em>を使う。</p>`
- `japanese-boundary-guard`: `<p>和食では* <code>umami</code>*を使う。</p>`

### モード選択の実務目安

- 通常のuser-facing proseで過変換抑制を優先: `japanese`（=`japanese-boundary-guard`）
- markdown-it と同じ挙動維持: `compatible`
- 過変換リスクより回復量優先: `aggressive`
- space-leading English/codeも意図的に強調する運用: `japanese-boundary`

### サンプルコーパスの補足

詳細比較と追加ケースは次を参照してください。

- `example/README.md`
- `example/author-intent-cases.html`
- `example/mixed-ja-en-stars-mode.html`
- `example/mixed-ja-en-stars-mode.txt`
- `example/inline-wrapper-matrix.html`
- `docs/note-mode-default.md`

## `japanese`（`japanese-boundary-guard`）の判定フロー（Step by Step）

このセクションでは、`mode: 'japanese'`（内部的には `japanese-boundary-guard`）が `*` / `**` を処理する順序を、実装上のフェーズに沿って説明します。

1. **区切り文字判定（Step 1〜7）**：各 `*` ランについて、まず `markdown-it` の判定を取得し、必要な箇所だけ日本語向けに調整します。
2. **強調トークン生成（Step 8）**：調整後の開閉候補を通常のinline処理でペアにします。
3. **トークン後処理（Step 9）**：リンクや参照リンクの近傍に残った、既知の安全な崩れだけを直します。

Step 1〜7は完成済みトークン列を書き換える処理ではなく、inline解析中の各 `*` ランに対する開閉判定です。Step 9だけが、inline解析後のトークン列を扱います。

- 開き側: 強調タグを開始する `*` / `**`
- 閉じ側: 強調タグを終了する `*` / `**`
- ラン (run): 連続した同じ記号のまとまり (`*`, `**`, `***` など)
- 行: `\n` で区切られる範囲

### TL;DR

- **基準を作る**：各 `*` ランで、先にプレーンな `markdown-it` の開閉判定を取得します。
- **必要な箇所だけ調整する**：`japanese` は近傍に日本語文脈があるランだけを補助し、安定している判定は維持します。
- **過変換を抑える**：`japanese-boundary-guard` は、空白に隣接するASCII開始区間を追加で保護します。
- **安全に仕上げる**：通常の強調ペアリング後、リンク/参照リンク近傍の高信頼な崩れだけをトークンのまま直します。

### Step 1: `markdown-it` の区切り文字判定を基準にする

各 `*` ランでは、strong-ja独自の条件を見る前に、`markdown-it` 本来の区切り文字判定を呼び出します。ここで得るのは、そのランの長さと、開き側・閉じ側になれるかという基準です。改行をまたぐ `**...**` など、`markdown-it` が通常解釈できるパターンも、この基準から組み立てられます。

例:

- Input: `カツ**丼も\n人気**です`
- `markdown-it` / `japanese` / `compatible`: `<p>カツ<strong>丼も\n人気</strong>です</p>`

モードごとの位置づけ:

- `compatible` は、この判定をそのまま返してStep 2〜7を通りません。
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` は、この判定を基準に必要なランだけを調整します。
- `aggressive` も同じ基準から始めますが、日本語文脈による絞り込みをせず、より広く調整します。

### Step 2: 日本語向け補助に進むかをランごとに決める

`japanese` は全文や完成済みトークン列を一括補正しません。inline解析中にランの直前・直後を調べ、近傍に日本語文脈がある場合だけStep 3以降の補助へ進みます。ここでいう日本語文脈は、主にひらがな・カタカナ・漢字・全角句読点/記号です。括弧や引用符に包まれた単一 `*` では、そのラッパーのすぐ外側も限定的に確認します。日本語文脈が見つからなければ、Step 1の判定をそのまま返します。

ここで確定する例:

- Input: `**sushi.**umami**`
- Output (`japanese`): `<p>**sushi.<strong>umami</strong></p>`
- 理由: 隣接文脈が英語寄りなので、日本語補助判定を使わず `markdown-it` 側の結果を使います。

次へ進む例:

- Input: `**味噌汁。**umami**`
- `。` など日本語文脈が隣接するため、補助判定経路へ進みます。

### Step 3: 安定している開閉方向は維持する

補助経路へ進んでも、`markdown-it` がすでに安定した開閉方向を返しているランは、その結果を優先します。strong-jaが補うのは、空白や日本語句読点のために候補から外れたランなど、局所的な緩和が必要な箇所です。

ここで確定する例:

- Input: `*寿司*は人気です。`
- Output: `<p><em>寿司</em>は人気です。</p>`

次へ進む例:

- Input: `*味噌汁。*umai*`
- 先頭の `*` を文字で残すと後ろの `*` が先にペアになりやすく、`*味噌汁。<em>umai</em>` 側に寄りやすい入力です。`japanese` では日本語側を先に閉じられるかを次の局所判定で見ます。

### Step 4: 局所判定は「同じ行」の近傍だけを見る

空白の外側やラッパーの外側を見るときも、探索範囲は現在の行内に限定します。改行をまたいで別の行の文字を近傍扱いにはしません。ただし、これはstrong-jaの追加判定の範囲です。最終的なペアリング自体はStep 8で通常のinline処理が行うため、Step 1で有効だった改行越しの強調を一律に禁止するものではありません。

ここで確定する例:

- Input: `*味噌汁。\n*umai*`
- Output (`japanese`): `<p>*味噌汁。\n<em>umai</em></p>`
- 理由: 先頭 `*` は改行先を近傍に含めないため、前半を閉じる方向には寄りません。

次へ進む例:

- Input: `*味噌汁。*umai*`
- 同じ行で日本語側と英語側が混在するため、次の単一 `*` 補正が効くケースです。

### Step 5（`japanese-boundary-guard` のみ）: 日英混在ガードで過変換を抑える

`japanese-boundary-guard` だけが持つ追加判定です。空白に隣接し、空白や引用符・括弧・コード記号などを除いた先頭がASCII語文字になる区間は、強調候補を厳しくします。これにより、英語断片だけが意図せず強調されるケースを減らします。このガードは単一 `*` だけでなく、`**` 以上のランにも適用されます。

ここで差が出る代表例:

- Input: `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard`: `<p>日本語です。* English* です。</p>`

- Input: `和食では* \`umami\`*を使う。`
- `japanese-boundary`: `<p>和食では<em> <code>umami</code></em>を使う。</p>`
- `japanese-boundary-guard`: `<p>和食では* <code>umami</code>*を使う。</p>`

### Step 6: 単一 `*` だけ向きを追加補正する

単独の `*` では、開始と終了の取り違えを防ぐため、同じ行の直前の単独の `*` と、そこから現在位置までの日本語の有無も確認します。この補正は `japanese-boundary` と `japanese-boundary-guard`（別名 `japanese`）で有効です。

ここで確定する例:

- Input: `*味噌汁。*umai*`
- `japanese` / `aggressive`: `<p><em>味噌汁。</em>umai*</p>`
- `compatible` / `markdown-it`: `<p>*味噌汁。<em>umai</em></p>`

次へ進む例:

- Input: `**味噌汁。**umami**`
- これは単一 `*` ではないため、Step 6 の補正対象外です。

このステップの補足ルール:

- 直前の単一 `*` をさかのぼって探すときは、文末記号（`。`、`！`、`？`、`.`, `!`, `?`, `‼`, `⁇`, `⁈`, `⁉`）で探索を止めます（ただし、現在の `*` に隣接する記号は除く）。
- これにより、前の文の壊れた `*` が次の文の単一 `*` 判定へ過剰に影響することを抑えます。

### Step 7: `**` 以上は Step 6 の単一 `*` 補正を使わない

`**`、`***`、`****` などのランも、Step 1の基準、Step 2〜5の日本語向け判定やガードを使います。適用しないのは、Step 6の「直前の単一 `*` までさかのぼる補正」だけです。複数記号のランに同じ補正を広げると別のペアリングまで変えやすいため、対象を単一 `*` に限定しています。

ここで確定する例:

- Input: `**味噌汁。**umami**という表現を使います。`
- `japanese`: `<p><strong>味噌汁。</strong>umami**という表現を使います。</p>`
- `compatible`: `<p>**味噌汁。<strong>umami</strong>という表現を使います。</p>`

### Step 8: 通常のinline処理でペアにし、無理なら文字として残す

各ランの開閉候補が決まると、`markdown-it` の通常のinline処理が候補同士をペアにして、`em_open` / `em_close` や `strong_open` / `strong_close` を作ります。安全にペアを作れない記号は、無理にタグ化せず文字として残ります。

ここで確定する例:

- Input: `**[**[x](v)](u)**`
- Output: `<p><strong>[</strong><a href="v">x</a>](u)**</p>`

### Step 9: 既知のパターンに沿って強調を補正する

インライン解析後に、リンクやインラインコードの周辺などで、既知のパターンに合う強調を補正します。`postprocess` を有効にすると、生成済みのトークン列を直接編集し、変更した最初のトークンから入れ子の深さを再計算します。

#### Step 9-1: collapsed reference の照合を `markdown-it` 方式に合わせる

##### 9-1A: `[label][]` の照合

参照リンクと参照画像は、インライン解析時に `markdown-it` が解決します。ラベルの照合では強調記号も文字列に含め、半角スペースと全角スペース、ノーブレークスペースを区別します。ラベルが一致しなかった場合や、文書全体でURLとタイトルの展開量が上限に達した場合も、後処理では元の解析結果を保ちます。

Mismatch example:

```markdown
献立は「[**寿司**][]」です。

[寿司]: https://example.com/
```

```html
<p>献立は「[<strong>寿司</strong>][]」です。</p>
```

Match example:

```markdown
献立は「[**寿司**][]」です。

[**寿司**]: https://example.com/
```

```html
<p>献立は「<a href="https://example.com/"><strong>寿司</strong></a>」です。</p>
```

##### 9-1B: インラインリンク（`[text](url)`）の扱い

インラインリンクの表示文字とリンク先はそのまま保ちます。たとえば、`[**注意**] [詳細](u)` のリンクの表示文字は、文書の別の場所に参照定義があっても「詳細」です。

例:

- Input: `メニューではmenu**[ramen](url)**と書きます。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`
- `aggressive`: `<p>メニューではmenu<strong><a href="url">ramen</a></strong>と書きます。</p>`
- `compatible` / `markdown-it`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`

- Input: `説明文ではこれは**[寿司](url)**です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>説明文ではこれは<strong><a href="url">寿司</a></strong>です。</p>`
- `compatible` / `markdown-it`: `<p>説明文ではこれは**<a href="url">寿司</a>**です。</p>`

##### 9-1C: インラインコード / 記号列の扱い

日本語モードの後処理では、コードを囲む `**` が文字として残ったときに、同じ段落などの本文に日本語があるかを確認します。コードの中身とリンクのラベルは、この判定から外します。

- ``é**`東京`**é`` は、コードの外に日本語がないため `é**<code>東京</code>**é` になります。
- ``例 é**`Tokyo`**é`` は `例 é<strong><code>Tokyo</code></strong>é` になります。前後に独立したリンク `[a](u)` を加えても、この強調は変わりません。

markdown-it がすでに解釈した強調は維持します。`aggressive` では日本語の有無を問いません。`compatible` と `postprocess: false` ではこの補正を行いません。

- Input: `昼食は**\`code\`**の話です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>昼食は<strong><code>code</code></strong>の話です。</p>`
- `compatible` / `markdown-it`: `<p>昼食は**<code>code</code>**の話です。</p>`

- Input: `注記では**aa\`stock\`**aaという記法を試します。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `compatible` / `markdown-it`: `<p>注記では**aa<code>stock</code>**aaという記法を試します。</p>`
- `aggressive`: `<p>注記では<strong>aa<code>stock</code></strong>aaという記法を試します。</p>`

- Input: `お店の場所は**{}()**です。`
- `japanese` / `japanese-boundary` / `japanese-boundary-guard` / `aggressive`: `<p>お店の場所は<strong>{}()</strong>です。</p>`
- `compatible` / `markdown-it`: `<p>お店の場所は**{}()**です。</p>`

#### Step 9-2: モードごとの後処理挙動

Step 9 では、リンクや参照リンクの周辺で崩れた強調記号を整える「後処理」を行います（オプション名は `postprocess` です）。

- 実行する mode: `japanese-boundary` / `japanese-boundary-guard`（=`japanese`）/ `aggressive`
- 実行しない mode: `compatible`（`markdown-it` 互換を優先）

後処理が主に扱うのは、リンク/参照リンク近傍の `*` / `**` 崩れです。  
ただし、インラインコード（`` `...` ``）やインライン HTML、画像/自動リンクなどをまたぐ区間は壊しやすいため、無理に直さずそのまま保持します。

#### Step 9-3: なぜ後処理はスキップや正規化を行うのか

後処理は「変換量を最大化する」より「壊れた HTML を作らない」を優先します。  
そのため、直せる見込みが高いときだけ変換し、迷うときは文字を残します。

変換を見送る代表例:

- `*` があっても、同じ区間にリンク/参照リンクの崩れ手がかりが弱い
  - 例: `メニューではmenu**[ramen](url)**と書きます。`
  - `japanese`: `<p>メニューではmenu**<a href="url">ramen</a>**と書きます。</p>`
  - 補足: リンクはあっても、英字隣接の境界で強制補正すると過変換になりやすいため、後処理は保守側を選びます。
- `***` ノイズが混在し、どこをタグ化すべきか曖昧
  - 例: `broken **tail [aa**aa***Text***and*More*bb**bb](https://x.test) after`
  - `japanese`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><em><em>and</em>More</em>bb**bb</a> after</p>`
  - 補足: `***` などのノイズが混ざる並びは境界誤判定を起こしやすく、無理にまとめて直すと崩れやすいため、保守的に残します。さらにこの例は英語-only で日本語文脈がないため、`japanese` モードではリンク tail 補正を積極適用しません（`aggressive` はより多く補正します）。
  - 対比（日本語文脈あり）: `broken **tail [aa**aa***Text***と*More*bb**bb](https://x.test) after`
  - `japanese` / `aggressive`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><strong>と<em>More</em>bb</strong>bb</a> after</p>`
  - `compatible`: `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><em><em>と</em>More</em>bb**bb</a> after</p>`
- `_` / `__` 強調が壊れ区間に混在し、`*` 系の安全補正条件を満たしにくい
  - 例: `崩れ **参照_ラベル_[ref と [x](v) の組み合わせ**`
  - `japanese`: `<p>崩れ <strong>参照_ラベル_[ref と <a href="v">x</a> の組み合わせ</strong></p>`
  - 補足: strong-ja は `_` 系を積極補正対象にしていないため、この種の区間は後処理で無理に再配置せず、`markdown-it` が作った構造を維持します（`postprocess:false` と同一出力）。
- インラインコードや HTML など、意味を壊しやすい要素をまたぐ
  - 例: `注記では**aa\`stock\`***tail*です。`
  - `japanese` / `compatible`: `<p>注記では**aa<code>stock</code>**<em>tail</em>です。</p>`
  - 補足: `**` の内側に英字（`aa`）とインラインコード（`` `stock` ``）が隣接し、さらに後続に `*tail*` が続くため、`**` を無理に `<strong>` 化すると範囲誤判定を起こしやすい並びです。
- 安全に直せる既知パターンに一致せず、強制変換すると壊れる可能性がある
  - 例: `**[**[x](v)](u)**`
  - `japanese`: `<p><strong>[</strong><a href="v">x</a>](u)**</p>`
  - 補足: 壊れ方が既知の安全補正パターンに合わない場合は、壊れた HTML を避けるため積極変換を行いません。

補足（「HTML を作らない」場合の見え方）:  
後処理が「この区間は直さない」と判断した場合、その区間では新しい強調タグを無理に作りません。結果として、少なくとも Step 9（後処理）由来の差分は増えず、`markdown-it` が作った構造に近い形を維持します（多くのケースで `postprocess:false` と同形）。

一方、変換に成功した場合でも、表示結果が同じ範囲でトークンの並びは正規化されることがあります。  
たとえば `[` / `]` / `[]` が別々の text token（文字トークン）に分割されることがあります。現在の実装は「文字列に戻して再解析しない」方式で、実行時に inline 再パースは行いません。

例（見た目は同じだが内部トークンが正規化される）:

- Input:
  ```markdown
  献立は「[**寿司**][]」です。

  [寿司]: https://example.com/
  ```
- Output:
  ```html
  <p>献立は「[<strong>寿司</strong>][]」です。</p>
  ```
- 説明: 出力 HTML は同じでも、内部では `[` / `]` / `[]` が扱いやすい単位に分割されることがあります（見た目上の差はありません）。

要点: 曖昧で壊れた入力では、「変換量の多さ」より「安全で読みやすい出力」を優先します。

## 挙動例

代表ケースのみを掲載しています（完全一覧は `test/readme-mode.txt`）。

補助資料:

- `example/inline-wrapper-matrix.html`
- `example/mixed-ja-en-stars-mode.html`

### 1) 日本語句読点の基本ケース

- Input: `**「だし」**は和食の基本です。`
- `japanese` / `aggressive`: `<p><strong>「だし」</strong>は和食の基本です。</p>`
- `compatible` / `markdown-it`: `<p>**「だし」**は和食の基本です。</p>`

### 2) 混在文でのモード差

- Input: `**天ぷら。**crunch**という表現を使います。`
- `japanese` / `aggressive`: `<p><strong>天ぷら。</strong>crunch**という表現を使います。</p>`
- `compatible` / `markdown-it`: `<p>**天ぷら。<strong>crunch</strong>という表現を使います。</p>`

- Input: `日本語です。* English* です。`
- `japanese-boundary`: `<p>日本語です。<em> English</em> です。</p>`
- `japanese-boundary-guard` / `compatible`: `<p>日本語です。* English* です。</p>`

### 3) 壊れ入力での安全優先

- Input: `**[**[x](v)](u)**`
- All modes: `<p><strong>[</strong><a href="v">x</a>](u)**</p>`

- Input: `注記では**aa\`stock\`***tail*です。`
- `japanese` / `compatible`: `<p>注記では**aa<code>stock</code>**<em>tail</em>です。</p>`
- 低信頼区間なので `**` を無理にタグ化しない

### 4) インラインリンク / インラインコード近傍

- Input: `説明文ではこれは**[ラーメン](url)**です。`
- `japanese` / `aggressive`: `<p>説明文ではこれは<strong><a href="url">ラーメン</a></strong>です。</p>`
- `compatible` / `markdown-it`: `<p>説明文ではこれは**<a href="url">ラーメン</a>**です。</p>`

- Input: `注記では**aa\`stock\`**aaという記法を試します。`
- `japanese` / `compatible` / `markdown-it`: `<p>注記では**aa<code>stock</code>**aaという記法を試します。</p>`
- `aggressive`: `<p>注記では<strong>aa<code>stock</code></strong>aaという記法を試します。</p>`

### 5) 英語のみの壊れ tail（`aggressive` 差分）

- Input: `broken **tail [aa**aa***Text***and*More*bb**bb](https://x.test) after`
- `japanese` / `compatible` / `markdown-it`:  
  `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><em><em>and</em>More</em>bb**bb</a> after</p>`
- `aggressive`:  
  `<p>broken **tail <a href="https://x.test">aa<strong>aa</strong><em>Text</em><strong>and<em>More</em>bb</strong>bb</a> after</p>`

## 互換性メモ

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

### 0.11 系から移行するときの注意点

強調の入れ子が成立している `*前 *中* 後*` は `<em>前 <em>中</em> 後</em>` になります。リンク内で強調の開始位置を動かすときは、改行を越えたり、取り消し線などの開閉が交差したりする補正を見送ります。`md.disable('emphasis')` を指定すると、リンクやコードを囲む `**` も記号のまま残ります。

たとえば、リンク内の `*準備\n説明*` は改行を含めて強調されます。`*準備\n*説明*` では「説明」の強調を保ち、先頭の `*` は文字として残します。通常の改行でも強制改行でも同じです。

**ブロック属性の解釈は、登録した属性プラグインに従います。** テンプレートの変数や本文中の波括弧をそのまま表示したい場合は、`@peaceroad/markdown-it-attrs` を推奨します。strong-ja は属性プラグインを自動登録しません。

たとえば、次の2行を `render()` に渡します。

```markdown
本文
{.x} text }
```

上流版 5.0.1 は2行目全体を属性として取り込みます。旧版の strong-ja で表示されていた `text }` も消えるため、移行時には余分な `}` を含む行を確認してください。

```html
<p class="x">本文</p>
```

改良版 5.0.1-p7d.2 では、2行目が本文に残ります。

```html
<p>本文
{.x} text }</p>
```

`本文 {.a}\n**強調**` でも、上流版は段落にクラスを付け、改良版は `{.a}` を本文に残します。区切り文字を `{%` と `%}` にした場合は、値に `}` を含む `{%#steps title=a}b%}` を上記のリストの属性行に書くと、どちらの版でも `ol` に `id="steps"` と `title="a}b"` が付きます。

**strong-ja による末尾の空白とタブの削除を廃止しました。** `renderInline('foo ')` は末尾の半角空白を保ち、`本文&#32;` と `本文&#9;` の末尾にもそれぞれ空白とタブが残ります。どちらの属性プラグインでも、`Text  {.class}` の属性直前にある半角空白2個のうち1個が残り、`<p class="class">Text </p>` になります。

### `markdown-it` 15のastral delimiter互換性

`markdown-it` 15は、14.2で導入された、強調 delimiter の前後判定でastral文字（サロゲートペア）を1つのUnicode code pointとして扱う挙動を維持しています。strong-jaの`compatible` modeは、この上流挙動に追随します。

一方、Japanese modeでは、strong-ja独自の緩和は日本語/CJK文脈がある場合だけ追加します。CJK統合漢字拡張Bなどのastral Han文字は、CJK文脈として扱います。

```markdown
*𠀋?*abc*
```

```html
<p><em>𠀋?</em>abc*</p>
```

emojiやsymbolだけで英字文脈にある場合は、astral文字であっても日本語文脈としては扱わず、`markdown-it`寄りの出力を維持します。

```markdown
*😀?*abc*
```

```html
<p>*😀?<em>abc</em></p>
```

ただし、日本語文中の記号列は既存の日本語文脈ルールにより強調されることがあります。たとえば`**😀**です`は`<p><strong>😀</strong>です</p>`になり得ます。`markdown-it` 15と完全に同じdelimiter挙動が必要な場合は、`mode: 'compatible'`を使ってください。

## オプション

### `mode`

- Type: `'japanese' | 'japanese-boundary' | 'japanese-boundary-guard' | 'aggressive' | 'compatible'`
- Default: `'japanese'`

### `mditAttrs`

- Type: `boolean`
- Default: `true`
- `false` にすると、インライン属性の例外を防ぐ処理が無効になり、CJK との併用時に改行を復元する処理が有効になります。

`renderInline('本文\n{.note}')` では、クラスを付ける段落がないため、末尾の `{.note}` を文字列として残します。これにより、どちらの登録順でも `markdown-it-attrs` 5.0.1 が改行直後の属性を処理する際に `errorHandler` に通知する `TypeError` を防ぎます。`parseInline()` でも同様です。`**例**{.note}` のように強調の直後に書いた属性は、従来どおり強調に付きます。`mditAttrs: false` または `mode: 'compatible'` の場合は、属性プラグインの挙動をそのまま使います。

### `postprocess`

- Type: `boolean`
- Default: `true`
- `false` にすると、解析後の強調トークンの補正を無効にします。インライン解析時の強調記号の判定には、引き続き選択したモードを使います。
- `mode: 'compatible'` では `true` でも補正は実行しません。
- 参照リンクの解決は、どのモードでも `markdown-it` が行います。

### `coreRulesBeforePostprocess`

- Type: `string[]`
- Default: `[]`
- `strong_ja_token_postprocess` より前に置きたい core rule 名を指定します。

並べ替えの対象は、strong-ja の登録時点ですでに存在するルールです。`text_join` は通常の順序のままにしてください。これを先に動かすと、エスケープした星印と本文の星印を区別する情報が失われ、`\*\*[東京](u)\*\*` が `<strong><a href="u">東京</a></strong>` になります。既定の順序では `**<a href="u">東京</a>**` です。順序を変える必要がある場合、`postprocess: false` でこの補正を止められます。

### `patchCorePush`

- Type: `boolean`
- Default: `true`
- `mditAttrs: false` かつ後から `cjk_breaks` が追加される構成で、rule 順序の崩れを抑える補助フックです。

### `markdown-it` の `breaks` 設定について

strong-ja は、強調を含む段落で和文と英数字の間の改行を半角空白に置き換える処理を廃止しました。`@peaceroad/markdown-it-cjk-breaks-mod` を併用する場合、改行を取り除くかどうかと句読点の後の空白幅は、そのプラグインの設定に従います。

たとえば、`**強調** こんにちは！\nWorld` の `\n` を通常の改行とすると、出力は次のように変わります。

- 既定では「！」の後に改行が残ります。markdown-it の `breaks: true` を指定すると、残った改行が `<br>` になります。
- `either: true` では `こんにちは！World` と続きます。
- `either: true` に `spaceAfterPunctuation: 'half'` を加えると `こんにちは！ World`、`'full'` を加えると `こんにちは！　World` になります。

既定では「！」が空白挿入の対象に含まれ、「。」は対象外です。`either: true` と `spaceAfterPunctuation: 'half'` を併用しても、`*例*文\nabc` は `<em>例</em>文abc`、`*例*文。\nabc` は `<em>例</em>文。abc` になります。

`mditAttrs: false` の場合は、`日\n{.x}` のように和文の後で `{` から始まる行の直前にあった通常の改行を、CJK が削除したときに復元します。`mode: 'compatible'` では復元しません。強制改行や文字参照 `&#10;` が表す改行は復元の対象外です。

`@peaceroad/markdown-it-cjk-breaks-mod` 0.2.1 では、`either: true` と `normalizeSoftBreaks: true` を併用すると、同じ段落に通常の改行がある場合に `&#10;` 由来の改行も消えることがあります。これは CJK 単独でも起きます。

## 補足

- レンダー単位で runtime-effective なオプションを上書きしたい場合は `state.env.__strongJaTokenOpt` を使います。
- 同じ `MarkdownIt` instance に対する repeated `.use(...)` は、first-install-wins の no-op として扱います。別の plugin option set を使いたい場合は `MarkdownIt` instance を作り直してください。
- runtime-effective な上書きキーは plugin オプションとマージされますが、rule 登録順など setup 時点で確定する挙動はレンダー時に切り替えできません。
- `mode` と `postprocess` は初回 install か per-render override 経由で runtime-effective です。`mditAttrs`、`patchCorePush`、`coreRulesBeforePostprocess` は最初の `.use(...)` 後は setup-time effective のままです。
- このプラグインはESMで、ピア依存として `markdown-it` の `^15.2.0` が必要です。今回の検証には 15.2.1 を使いました。
- Token生成には公開APIの`MarkdownIt.Token` static classを使い、空白判定には実行中parserの`md.utils`を使います。core ruleの調査（`ruler.__rules__`）と`scanDelims` prototype patchには引き続き依存するため、parser内部の変更時は追随が必要になる場合があります。
- `scanDelims` patch は同一プロセス内で `MarkdownIt` prototype ごとに 1 回だけ適用されます。
