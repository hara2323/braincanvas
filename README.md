# BrainCanvas

開発や研究の考えを整理するためのキャンバスアプリ（作成中）。

- 付箋・文字・Mermaid の図・画像を、無限に広がるキャンバスに自由に置く
- アプリ本体は 1 つ。盤面は、リポジトリの中の好きなフォルダに置いた `.braincanvas/` に保存する
- 保存はテキストで、Claude などのエージェントも直接読み書きできる

今は最初の版を作っているところ。盤面の一覧、カード・枠・線の表示と編集、Claude Code が書き換えた盤面をすぐ画面に出すところまでできている。履歴（前の版に戻す）はまだない。決まったことと決まっていないことは [docs/design.md](docs/design.md) にある。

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
- `braincanvas shot <盤面ファイル> [--frame <枠の名前か id>] [--out <フォルダ>]`：窓を出さずに盤面を PNG にして、そのパスを出す。Claude が盤面を見た目どおりに見るためのもの（skill が使い方を教える）。1 枚に収まらない盤面は、全体図と枠ごとの画像に分ける
- Claude Code には「今の話を盤面にして」などと頼む。Claude が書いた盤面は、一覧の上の ↻ で一覧に出る

## 開発で動かす

```sh
npm run dev
```
