# BrainCanvas

開発や研究の考えを整理するためのキャンバスアプリ（作成中）。

- 付箋・文字・Mermaid の図・画像を、無限に広がるキャンバスに自由に置く
- アプリ本体は 1 つ。盤面は、リポジトリの中の好きなフォルダに置いた `.braincanvas/` に保存する
- 保存はテキストで、Claude などのエージェントも直接読み書きできる

今は最初の版を作っているところ。盤面の一覧、カード・枠・線の表示と編集、Claude Code が書き換えた盤面をすぐ画面に出すところ、Claude が盤面を読む・書き換える・見るためのコマンド、枠の中を自動で並べる並べ方までできている。履歴（前の版に戻す）はまだない。決まったことと決まっていないことは [docs/design.md](docs/design.md) にある。

## 入れ方

このリポジトリの一番上で：

```sh
npm ci
# braincanvas コマンド（~/.local/bin が PATH に入っていること）
ln -s "$PWD/bin/braincanvas" ~/.local/bin/braincanvas
# Claude Code の skill（盤面の書き方の決まりを、どのリポジトリの Claude Code にも教える）
ln -s "$PWD/skills/braincanvas" ~/.claude/skills/braincanvas
```

## 使い方

- `braincanvas [フォルダ]`：アプリを起動し、フォルダ（省略すると今いるフォルダ）を開く。起動のたびに、このリポジトリのコードをビルドしてから起動する
- `braincanvas outline <盤面ファイル> [--frame <枠の名前か id>] [--text]`：枠の入れ子と中身・線をテキストにして出す。Claude が座標を計算せずに盤面を読むためのもの
- `braincanvas edit <盤面ファイル> [--dry-run] [--shot]`：標準入力で受け取った操作（枠を作る・カードを入れる・移す・消す・文を変える・線を足す など）をまとめて盤面に当てる。座標はコマンドが決め（置く場所は、並びの順か、相手の上・下・左・右で指定する）、カードの高さは窓を出さずに測る。Claude が座標を計算せずに盤面を書き換えるためのもの
- `braincanvas shot <盤面ファイル> [--frame <枠の名前か id>] [--out <フォルダ>]`：窓を出さずに盤面を PNG にして、そのパスを出す。Claude が盤面を見た目どおりに見るためのもの。1 枚に収まらない盤面は、全体図と枠ごとの画像に分ける。画像は盤面と同じ `.braincanvas/` の中の `shots/` に書き、撮るたびに同じ盤面の前の画像を消す
- 枠には並べ方の値（縦 1 列・横 1 行・格子・列ごとに積む・自由）を付けられる。値のある枠は、Claude が edit で書き換えても、アプリで中を触っても、値どおりに並び直る（Figma の Auto Layout に近い）。値は edit の `layout` で付け、アプリでは枠の右クリックの「自動で並べる」「自動で並べるのをやめる」で付け外しする
- 3 つのコマンドの使い方は、skill（`skills/braincanvas/SKILL.md`）が Claude に教える。コマンドごとの書き方（edit の操作と位置の書き方など）は `braincanvas <shot・outline・edit> --help` で出る
- Claude Code には「今の話を盤面にして」などと頼む。Claude が書いた盤面は、一覧の上の ↻ で一覧に出る

## 開発で動かす

```sh
npm run dev
```
