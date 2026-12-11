// `braincanvas <コマンド> --help` で出す、コマンドごとの書き方。
// skill は会話の始めにしか読まれず、長い会話では古いまま残る。打つたびに今のコードから出るここを、書き方の正とする。
// edit の操作の表は、edit-ops の OP_FIELDS と食い違わないことをテストで確かめる（操作や項目を変えたら、ここも直す）

import type { CommandName } from './command-args'

const SHOT_HELP = `使い方: braincanvas shot <盤面ファイル> [--frame <枠の名前か id>] [--out <フォルダ>]
  窓を出さずに、アプリと同じ描き方で盤面を PNG にします。1 枚ごとに、パス・何を撮ったか・大きさ・画像のトークンの目安を出します
  --frame  1 つの枠だけを撮る
  --out    画像を書くフォルダ（省くと OS の一時フォルダ）。その中に新しいフォルダを作って書く

撮り方
  1 枚に収まる盤面は 1 枚（0.5 倍）にする。収まらなければ、縮めた全体図、一番外側の枠ごと、枠の外のカードに分ける
  読むのはファイルなので、アプリで書いている途中の文字は写らない。アプリがまだ置いていないノードは写さず、数を出す
  画像には id も正確な文も出ない。書き換えに使うものは outline で読む
`

const OUTLINE_HELP = `使い方: braincanvas outline <盤面ファイル> [--frame <枠の名前か id>] [--text]
  枠の入れ子と中身・線をテキストにして出します。位置は出さず、入れ子と並びの順で表します
  --frame  1 つの枠と、その中だけを出す
  --text   カードの文を全部出す（なければ 1 行目だけ）

出力
  1 行目     盤面のファイル。2 行目はカード・枠・線の数
  枠         枠「<名前>」 <id>  <並びの向き>。並びの向きは 縦 1 列・横 1 行・自由な置き方・空。中身は字下げして並びの順に出す
  カード     <id>  <1 行目>  （ほか N 行・色 赤）
  線         <id>  <端> → <端>  「<ラベル>」。端は、カードなら 1 行目、枠なら名前
  最後       アプリがまだ置いていないノードと、点検（カードの重なり・枠からのはみ出し）
`

const EDIT_HELP = `使い方: braincanvas edit <盤面ファイル> [--dry-run] < 操作
  標準入力の操作をまとめて盤面に当て、結果を出します。座標はコマンドが決めます
  --dry-run  書かずに、書くとどうなるかだけを出す

操作の渡し方
  1 行に 1 つの JSON で渡す（JSON の配列か、オブジェクト 1 つでもよい）。<<'EOF' で渡し、文の中の改行は \\n と書く
  前から順に当てる。1 つでも当てられなければ何も書かず、どの操作がなぜだめかを出す

操作（? は省いてよい。位置は下の「位置」）
  frame   label?, in?, 位置?, color?, key?        空の枠を作る。in を省くと、位置の相手の入っている所か、盤面の一番上
  put     in?, items, 位置?                       items をこの順で in に入れる。文字は今あるカードか枠を移す（枠は中身ごと）。{"text": ..., "color"?: ..., "key"?: ...} は新しいカードを作る
  delete  id, was?, contents?                     カード（was が要る）・線・枠を消す。枠を消しても中身は残す（"contents": true で中身も消す）。消したノードの線も消す
  text    id, was, text                           カードの文を変える。高さは新しい文に合わせる
  color   id, color                               カード・枠・線の色を変える。null で色を消す
  rename  id, label                               枠の名前を変える。"" で名前を消す
  line    from, to, label?, arrow?, color?, key?  線を足す。arrow は "to"（既定）・"from"・"both"・"none"

位置（どれか 1 つ。省くと "at": "end"）
  "at": "start" か "end"                          並びの先頭か末尾。自由な置き方の所では、全部の上か下
  "above"・"below"・"leftOf"・"rightOf": <相手>   相手の上・下・左・右。どの並びでも使える。置く場所を言われたらこれを使う
  "after"・"before": <相手>                       縦 1 列・横 1 行の中で、相手の後か前。自由な置き方の所では使えない
  <相手> は in のすぐ中にあるもの。in を省くと、相手の入っている所に入れる
  盤面の一番上は、位置が並びに見えても、いつも自由な置き方として扱う（今あるものを動かさない）
  縦 1 列で左右に置くと（横 1 行で上下に置くと）、中身が相手だけならその向きの並びに、ほかにもあれば自由な置き方に変えてから置く

指し方（id・in・<相手>・from・to・items の文字）
  outline に出る id、同じ操作の並びで先に付けた key、ほかと重ならない枠の名前
  key はその操作の並びの中だけの仮の名前。付いた id は結果に出る
  was は、outline に出るカードの 1 行目。違えば、読んだ後に変わったとみなして何も書かない
  色は "1" 赤・"2" 橙・"3" 黄・"4" 緑・"5" 水色・"6" 紫、または "#rrggbb"

例：盤面の一番上に枠を作ってカードを入れ、今あるカードを枠「Design」の右へ移す
  braincanvas edit <盤面ファイル> <<'EOF'
  {"op": "frame", "label": "Summary", "at": "start", "key": "sum"}
  {"op": "put", "in": "sum", "items": [{"text": "## Decided\\nRetry three times"}]}
  {"op": "put", "items": ["e5f60718293a4b5c"], "rightOf": "Design"}
  EOF

出力
  書いたか、変わった数、作ったもの（<id>  <種類と名前>  key: <key>）、触った所の outline、
  この変更で新しくできた重なり・枠からのはみ出し（点検）
`

const HELP: Record<CommandName, string> = {
  shot: SHOT_HELP,
  outline: OUTLINE_HELP,
  edit: EDIT_HELP
}

/** コマンドの書き方 */
export function commandHelp(name: CommandName): string {
  return HELP[name]
}
