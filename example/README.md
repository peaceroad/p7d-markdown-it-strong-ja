# strong-ja の作例とモード別の比較

[強調の範囲を入力と出力で確かめる](emphasis-boundaries.md)には、リンク内の通常の改行と強制改行、取り消し線、入れ子、コード、参照リンクなど14件の作例があります。

リポジトリのルートで次のコマンドを実行すると、[比較スクリプト](compare-emphasis.js)が各例の Markdown を変換し、掲載した HTML と照合します。

```sh
node example/compare-emphasis.js
```

各例について、既定の `japanese` の出力と、結果が異なる設定の出力を表示します。`compatible` が素の `markdown-it` と同じ HTML を返すことも確認します。

## モード別の比較資料

手元の HTML ファイルをブラウザーで開くと、モードごとの出力を並べて確認できます。

- [日英混在文の比較](mixed-ja-en-stars-mode.html)では、[8件の入力](mixed-ja-en-stars-mode.txt)について、強調タグの数と本文に残る `*` の数を比べます。
- [執筆者の意図と出力の比較](author-intent-cases.html)では、[16件の入力と想定した意図](author-intent-cases.txt)について、望ましいとした出力と各モードの出力を照合します。
- [リンクとコードの境界の比較](inline-wrapper-matrix.html)では、リンクやコードの前後の文字と強調記号の組み合わせを確認できます。最初に既定の `japanese`（`japanese-boundary-guard`）が開きます。ほかのモードも見出しから開いて比較できます。

### 比較用の HTML を再生成する

```bash
node example/render-mode-html.js
node example/render-author-intent-html.js
node example/render-inline-wrapper-matrix-html.js
```

## 評価観点

- 互換性: `markdown-it` と同じ出力を維持できるか
- 出力の自然さ: 日本語文として読んだときに強調の境界が自然か
- 入出力の直感性: 入れた `*` / `**` に対して予想しやすい出力か
- 回復力: 壊れた入力でも強調をどれだけ救済できるか
- 安全性: 壊れ入力でタグ破綻を起こさないか（fail-safe）
- 可搬性: 他 plugin 併用時に壊れにくいか
- 速度: 修復経路での追加コストが小さいか

### このディレクトリでまだ弱い点

- `mixed-ja-en-stars-mode.*` の集計は `em` / `strong` / literal `*` の数と `markdown-it` 差分が中心で、「人間にとってどの出力が一番自然か」を直接ロックしてはいない
- `author-intent-cases.*` の `preferred` / `acceptable` は人手で付けた編集上の仮説であり、正解ラベルや実測精度ではない
- 現在の corpus は小さく、guard の長所を確認するケースが多い。調整に使っていない holdout corpus はまだない
- そのため、回復量が多いモードと執筆者意図に最も近いモードがズレるケースや、同じ入力からは判別不能な意図を分けて読む必要がある

## author-intent corpus で確認したいこと

`author-intent-cases.*` は、単なるタグ数比較ではなく「この入力ではどのモードが一番自然か」を見るための補助コーパスです。

各ケースは次の情報を持ちます。

- `title` は一覧と各ケースに表示する日本語の見出しです。省略すると `[case ...]` の名前を使います。
- `intent`: その入力で書き手が何を強調したかったか
- `preferred`: その意図に最も合うと考えるモード
- `acceptable`: 妥協可能なモード
- `focus`: そのケースで見たい論点
- `markdown`: 実際の入力

この corpus は現時点では **自動採点用ではなく、人手レビュー用** です。

生成ページでは次の2種類の数値を分けて表示します。

- `Assigned preferred count`: `preferred` にその mode を直接指定した件数。コーパスの注釈分布であり、mode の精度ではない
- `Preferred-output coverage`: その mode の HTML が、各ケースの preferred mode の HTML と一致した件数。同じ出力になる mode を同点として扱う

後者は「preferred に別の mode 名が書かれていても、実際の HTML が同じ」ケースを数え落とさないための補助値です。ただし、preferred 自体が人手仮説なので、これも一般的な精度ではありません。

## 現時点の author-intent 所見

現在の `author-intent-cases.txt` は 16 ケースです。

各モードをそのケースの推奨モードに選んだ件数

- `japanese-boundary-guard` は12件
- `japanese-boundary` は3件
- `compatible` は1件
- `aggressive` は0件

各モードの HTML がそのケースの推奨モードの HTML と一致した件数

- `japanese-boundary-guard`: `13/16`
- `japanese-boundary`: `12/16`
- `aggressive`: `9/16`
- `compatible`: `8/16`

## 強調の範囲を読んで確認した結果

日本語の本文では、既定の `japanese`（`japanese-boundary-guard`）を推奨します。判断の決め手は、強調したい語句の前後にある助詞や次の文が、普段どおりに読めることです。

- `和食の基本は**「だし」**です。` では、かぎ括弧を含む「だし」だけが太字になります。続けて `**「戻る」**と**「進む」**` と書いても、助詞の「と」は太字になりません。
- [混在文の2件目](mixed-ja-en-stars-mode.txt#L7)では、「寿司」と『ラーメン』のリンクを個別に強調できます。参照リンクの定義前の空行も必要です。比較ページでは本文の4件と参照形式の3件を合わせて、リンクが7件あることを確認します。
- `*味噌汁。*umai* と書いてしまった。次の文では*だし*も強調したい。` では、末尾の余分な星印が `umai*` として残ります。「味噌汁。」と「だし」が別々に強調され、間の文は通常の文字で読めます。

### 意図とずれる例

- `日本語でも*English term*は` では英語が強調されます。`料理メモでは* English craft*という` や ``和食では* `umami`*を`` のように星印の直後に空白があると、既定では星印が残ります。強調したい場合は内側の空白を除くか、`japanese-boundary` を選びます。
- [混在文の4件目](mixed-ja-en-stars-mode.txt#L19)を短くした `前* English*と*English*を比較します。` では、既定と素の markdown-it は「と」だけを強調します。両方の英語を強調するなら `前*English*と*English*を比較します。` と書きます。最初の星印を本文に残したい場合は `\* English\*` のようにエスケープします。
- [閉じ忘れの例](mixed-ja-en-stars-mode.txt#L27)では、冒頭の `**非常に多彩です。` から、別の文の「職人の技」の直前まで太字が続きます。日本語の句点で強調が必ず閉じるわけではありません。
- [リンクとコードの境界](inline-wrapper-matrix.html)では、`menu**[ramen](url)**と` のリンクは太字になりません。英字と星印の間に空白を入れた `menu **[ramen](url)**と` なら太字になります。

各ケースで望ましいとした HTML に一致したのは、既定の `japanese` が16件中13件、`japanese-boundary` が12件で、差は1件です。両モードの出力を直接比べると、16件中7件で HTML が異なります。

ケース2と3では、同じ `日本語です。* English* です。` に正反対の意図を設定しています。入力だけでは意図を判別できないため、既定では英語の前の空白を手掛かりに変換を控えます。

## `japanese-boundary-guard` を超える候補

研究候補としては、`space-leading ASCII` を一律に抑制せず、次のような追加証拠がある場合だけ許可する contextual guard を考えられます。

- 単一 `*` で、閉じ delimiter の直後が空白ではなく日本語の助詞・本文へ続く
- code/link wrapper を含むが、開閉 marker が局所的に対になっている
- `***` 以上の複合 run や両側空白の区間は従来どおり strict に保つ

この方針なら、`* English craft*という...` や ``* `umami`*を...`` を救済しつつ、`* English* です` のような独立断片を抑制できる可能性があります。

ただし、現段階では default として実装しません。

- same-source control のように、入力から判別不能な intent は解決できない
- 現在の 16 ケースへ合わせると overfit になり、未知の prose で過変換を増やす可能性がある
- opener 判定時に対応 closer 側の文脈を見る必要があり、`scanDelims` の局所性・速度・予測可能性を悪化させる
- 積極回復を望む利用者には、既存の `japanese-boundary` が明示的な opt-in としてすでに存在する

候補を追加するなら、既存 corpus とは別の holdout で改善を確認し、`compatible` parity、no-op 性能、複数 plugin 構成を通したうえで、default 置換ではなく experimental mode として導入するのが安全です。

## 次に増やすべきケース

- 意図どおりに日本語語句だけを強調したいケース
- 日英混在で「英語側は強調したくない」ケース
- 逆に、日英混在でも英語語句を強調したいケース
- 同じ Markdown に異なる intent を与える same-source ambiguity control
- tuning に使わない holdout ケース
- space-leading ASCII の直後が空白・助詞・句読点・文末になる最小対照ケース
- code/link/ref の外側に `*` / `**` を置いたケース
- 同一段落内で複数文にまたがるケース
- 単一 `*` の spillover を止めたいケース
- fail-safe を優先して literal `*` を残したいケース

補足:

- **同一段落内の複数文ケースは重要** です。`scanDelims` の前方/後方文脈や sentence-boundary stop、postprocess の局所修復がこの単位で効くためです
- 一方で、**段落をまたぐケースは優先度が下がります**。`markdown-it` の inline scope 自体が段落で切れるので、同じ意味での spillover は起きにくいです

## どう確認するか

おすすめの進め方は次の順です。

1. `author-intent-cases.txt` に「執筆者意図が明確なケース」を少数ずつ追加する  
2. `node example/render-author-intent-html.js` で全モードを並べて見る  
3. `preferred` / `acceptable` の指定が実際の見た目と合うかをレビューする  
4. `Assigned preferred count` ではなく、同一 HTML を同点にした `Preferred-output coverage` も確認する
5. 迷うケースは corpus から外さず、`acceptable` や same-source control で「どこが曖昧か」を明示する
6. tuning corpus と holdout を分けてから、mode default や guard 条件の見直しを考える

要するに、次に必要なのは「実装ロジックをすぐ大きく変えること」ではなく、  
**author-intent 付きのサンプルを増やして、自然さの判断材料を蓄積すること** です。

## モードの違い

- `compatible` は `markdown-it` の開閉判定を使い、強調の後処理を行いません。
- `japanese-boundary` は、日本語の近くで `*` の開閉条件を緩め、リンクやインラインコードの周囲で強調の範囲を補正します。
- `japanese-boundary-guard`（既定の `japanese`）は、さらに `* English*` などの空白のあとに英数字が続く場合に変換を控えます。
- `aggressive` は日本語の有無を問わず、開閉判定や後処理の補正を行います。

## 日英混在文8件の集計

- `compatible`
  - `markdown-it` 一致: `8/8`
  - `em`: `56`, `strong`: `42`
  - literal `*`: `52`
- `japanese-boundary`
  - `markdown-it` 一致: `1/8`
  - `em`: `55`, `strong`: `47`
  - literal `*`: `34`
- `japanese-boundary-guard`
  - `markdown-it` 一致: `2/8`
  - `em`: `55`, `strong`: `47`
  - literal `*`: `34`
- `aggressive`
  - `markdown-it` 一致: `0/8`
  - `em`: `58`, `strong`: `50`
  - literal `*`: `16`

注記:

- この数字は **example corpus 限定** です。全体品質の絶対値ではなく、モード差の傾向をみる指標です。

## 日英混在文8件でのモード別評価

### compatible

- 強み:
  - 互換性が最も高い
  - 他 plugin との予測可能性が最も高い
- 弱み:
  - 日本語混在の壊れ入力を積極的には救済しない
  - literal `*` が残りやすい
- 向く用途:
  - 既存 Markdown 互換が最優先の環境

### japanese-boundary

- 強み:
  - 日本語文脈での強調補助が効きやすい
  - `aggressive` より過変換を抑えやすい
- 弱み:
  - 日英混在で、半角スペース隣接の ASCII 開始を強調しすぎることがある
- 向く用途:
  - 日本語主体で、回復力と保守性の中間を取りたい環境

### japanese-boundary-guard

- 強み:
  - `japanese-boundary` の補助は維持しつつ、混在文での過変換を抑える
  - 実運用のバランスが良い
- 弱み:
  - 入力者が「もっと積極回復」を期待すると弱く見えるケースがある
- 向く用途:
  - 日本語/日英混在の通常利用（デフォルト推奨）

### aggressive

- 強み:
  - 回復量が最大
  - literal `*` を最も減らせる
- 弱み:
  - 過変換リスクが最も高い
  - 文境界をまたぐ強調の違和感が出やすい
- 向く用途:
  - 壊れ入力をできるだけタグ化したいバッチ変換

## 評価の限界と関連資料

執筆者の意図を付けた16件は、モードを検討するために選んだ例です。調整に使っていない独立した事例での評価はまだ行っていません。

- [既定モードの選定理由](../docs/note-mode-default.md)
- [後処理の実装](../docs/note-post-processing.md)
- [後処理の移行記録](../docs/note-post-processing-dev-log.md)

## テストとの対応

- fail-safe 固定:
  - `test/post-processing/fail-safe-cases.txt`
  - `test/post-processing.test.js`
- token-only 進捗可視化:
  - `test/post-processing/token-only-regressions.txt`
  - `test/post-processing-progress.test.js`

進捗確認コマンド:

```bash
npm run test:postprocess
npm run test:tokenonly-progress
```
