# Example Evaluation Notes

この `example/` は、`mixed-ja-en-stars-mode.txt` を元に各モードの出力を比較し、  
「入力時の直感」と「出力の自然さ」を確認するためのディレクトリです。

## Files

- `mixed-ja-en-stars-mode.txt`: 比較用 Markdown ケース（現在 8 ケース）
- `render-mode-html.js`: 比較 HTML 生成スクリプト
- `mixed-ja-en-stars-mode.html`: 生成済み可視化結果
- `author-intent-cases.txt`: author-intent 付き自然さ確認コーパス（人手評価向け）
- `render-author-intent-html.js`: author-intent コーパスの比較 HTML 生成スクリプト
- `author-intent-cases.html`: 上記コーパスの生成済み可視化結果
- `render-inline-wrapper-matrix-html.js`: `* / **` と `inline code/link` の境界マトリクス可視化スクリプト
- `inline-wrapper-matrix.html`: 上記マトリクスの生成済み可視化結果
  - 注: `default(japanese)` は `japanese-boundary-guard` のエイリアスなので、重複表示を避けるため matrix 本体では省略

## How To Regenerate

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

Assigned preferred count:

- `japanese-boundary-guard`: preferred `12`
- `japanese-boundary`: preferred `3`
- `compatible`: preferred `1`
- `aggressive`: preferred `0`

Preferred-output coverage:

- `japanese-boundary-guard`: `13/16`
- `japanese-boundary`: `12/16`
- `aggressive`: `9/16`
- `compatible`: `8/16`

## 強調の範囲を読んで確認した結果（0.11.0）

日本語の本文では、既定の `japanese`（`japanese-boundary-guard`）を推奨します。判断の決め手は、強調したい語句の前後にある助詞や次の文が、普段どおりに読めることです。

- `和食の基本は**「だし」**です。` では、かぎ括弧を含む「だし」だけが太字になります。続けて `**「戻る」**と**「進む」**` と書いても、助詞の「と」は太字になりません。
- [混在文の2件目](mixed-ja-en-stars-mode.txt#L7)では、「寿司」と『ラーメン』のリンクを個別に強調できます。参照リンクの定義前の空行も必要です。比較ページでは本文の4件と参照形式の3件を合わせて、リンクが7件あることを確認します。
- `*味噌汁。*umai* と書いてしまった。次の文では*だし*も強調したい。` では、末尾の余分な星印が `umai*` として残ります。「味噌汁。」と「だし」が別々に強調され、間の文は通常の文字で読めます。

### 意図とずれる例

- `日本語でも*English term*は` では英語が強調されます。`料理メモでは* English craft*という` や ``和食では* `umami`*を`` のように星印の直後に空白があると、既定では星印が残ります。強調したい場合は内側の空白を除くか、`japanese-boundary` を選びます。
- [混在文の4件目](mixed-ja-en-stars-mode.txt#L19)を短くした `前* English*と*English*を比較します。` では、既定と素の markdown-it は「と」だけを強調します。両方の英語を強調するなら `前*English*と*English*を比較します。` と書きます。最初の星印を本文に残したい場合は `\* English\*` のようにエスケープします。
- [閉じ忘れの例](mixed-ja-en-stars-mode.txt#L27)では、冒頭の `**非常に多彩です。` から、別の文の「職人の技」の直前まで太字が続きます。日本語の句点で強調が必ず閉じるわけではありません。
- [リンクとコードの境界](inline-wrapper-matrix.html)では、`menu**[ramen](url)**と` のリンクは太字になりません。英字と星印の間に空白を入れた `menu **[ramen](url)**と` なら太字になります。

16件で既定と `japanese-boundary` の差は1件です。同じ `日本語です。* English* です。` に正反対の意図を与えた2件もあります。入力だけから判別できない場合は、英語の前の空白を手掛かりに変換を控える方針を維持します。

## `japanese-boundary-guard` を超える候補

研究候補としては、`space-leading ASCII` を一律に抑制せず、次のような追加証拠がある場合だけ許可する contextual guard を考えられます。

- 単一 `*` で、閉じ delimiter の直後が空白ではなく日本語の助詞・本文へ続く
- code/link wrapper を含むが、開閉 marker が局所的に対になっている
- `***` 以上の複合 run や両側空白の区間は従来どおり strict に保つ

この方針なら、`* English craft*という...` や `* \`umami\`*を...` を救済しつつ、`* English* です` のような独立断片を抑制できる可能性があります。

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

## モード仕様（実装上）

- `compatible`
  - `markdown-it` の delimiter 判定をそのまま使う
  - 日本語向け局所補助をしない
  - link/ref の postprocess 補正をしない
- `japanese-boundary`
  - baseline-first（`markdown-it` 判定を土台）
  - 日本語文脈がある `*` 近傍のみ局所補助
  - link/ref の postprocess 補正あり
- `japanese-boundary-guard`（`japanese` の実体）
  - `japanese-boundary` の仕様を含む
  - `* English*` など「半角スペース隣接 + ASCII 開始」の過変換を抑制
  - このガードは `*` 本数（`*`, `**`, `***`...）に依存せず適用
- `aggressive`
  - 先頭側の回復を最も積極化
  - link/ref の postprocess 補正あり
  - 回復量は増えるが過変換リスクも増える

## 現在の集計（このサンプル 8 ケース）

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

## モード別評価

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

## 現行の主な課題

- postprocess は strict token-only 化済み（runtime の reparse fallback なし）
- 未知の malformed 入力は fail-safe で非変換（壊すより残す）
- author-intent corpus は追加済みだが、まだ小さな curated set であり、独立した holdout はない
- mode default の判断記録は `docs/note-mode-default.md` を参照
- 実装詳細は `docs/note-post-processing.md`、移行ログは `docs/note-post-processing-dev-log.md` を参照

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
