import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type StateCommand
} from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'

// 太字と斜体の印。太字は * 2 つ、斜体は * 1 つ（***文字*** は太字で斜体）
const STAR = '*'
const BOLD = 2
const ITALIC = 1
// 数える * の数の上限（*** まで）
const MAX_STARS = 3

/** pos から step の向き（-1 は前、1 は後ろ）に続く * の数（MAX_STARS まで）。limit の手前で止める */
function countStars(state: EditorState, pos: number, step: -1 | 1, limit: number): number {
  let count = 0
  while (count < MAX_STARS) {
    const at = step === 1 ? pos + count : pos - count - 1
    if (step === 1 ? at >= limit : at < limit) break
    if (state.sliceDoc(at, at + 1) !== STAR) break
    count++
  }
  return count
}

/** 両側に同じ数ずつある * が、size の印を含むか（太字は 2 つ以上、斜体は 1 つか 3 つ） */
function hasMark(stars: number, size: number): boolean {
  return size === BOLD ? stars >= BOLD : stars % 2 === 1
}

/** 1 つの選択の範囲で、size の印を付けるか外す。
 * 範囲のすぐ外にある印（**文字** の文字を選んだとき）と、範囲の両端にある印（**文字** を丸ごと選んだとき）を外す。
 * なければ範囲の両側に付ける。何も選んでいなければ印を 2 つ入れ、間に入力の位置を置く */
function toggleRange(
  state: EditorState,
  range: SelectionRange,
  size: number
): { changes: { from: number; to?: number; insert?: string }[]; range: SelectionRange } {
  const outside = Math.min(
    countStars(state, range.from, -1, 0),
    countStars(state, range.to, 1, state.doc.length)
  )
  if (hasMark(outside, size)) {
    return {
      changes: [
        { from: range.from - size, to: range.from },
        { from: range.to, to: range.to + size }
      ],
      range: EditorSelection.range(range.from - size, range.to - size)
    }
  }
  // 範囲の内側の両端。前と後ろの * が重ならないように、真ん中で数えるのを止める
  const middle = Math.floor((range.from + range.to) / 2)
  const inside = Math.min(
    countStars(state, range.from, 1, middle),
    countStars(state, range.to, -1, middle)
  )
  if (!range.empty && hasMark(inside, size)) {
    return {
      changes: [
        { from: range.from, to: range.from + size },
        { from: range.to - size, to: range.to }
      ],
      range: EditorSelection.range(range.from, range.to - size * 2)
    }
  }
  const mark = STAR.repeat(size)
  return {
    changes: [
      { from: range.from, insert: mark },
      { from: range.to, insert: mark }
    ],
    range: EditorSelection.range(range.from + size, range.to + size)
  }
}

/** 選んだ文字に size の印（太字・斜体）を付けるか外すコマンド */
function toggleMark(size: number): StateCommand {
  return ({ state, dispatch }) => {
    const spec = state.changeByRange((range) => toggleRange(state, range, size))
    dispatch(state.update(spec, { scrollIntoView: true, userEvent: 'input' }))
    return true
  }
}

/** 選んだ文字を太字にする。太字なら外す（⌘B） */
export const toggleBold = toggleMark(BOLD)

/** 選んだ文字を斜体にする。斜体なら外す（⌘I） */
export const toggleItalic = toggleMark(ITALIC)

/** 選んだ文字をリンクの文字にし、URL を書く位置に入力の位置を置く（⌘L）。
 * 何も選んでいなければ `[]()` を入れ、リンクの文字を書く位置に入力の位置を置く */
export const insertLink: StateCommand = ({ state, dispatch }) => {
  const spec = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    const link = `[${text}]()`
    // 選んでいれば ( の後ろ、選んでいなければ [ の後ろ
    const cursor = range.empty ? range.from + 1 : range.from + link.length - 1
    return {
      changes: { from: range.from, to: range.to, insert: link },
      range: EditorSelection.cursor(cursor)
    }
  })
  dispatch(state.update(spec, { scrollIntoView: true, userEvent: 'input' }))
  return true
}

/** ⌘B・⌘I・⌘L（Windows・Linux では Ctrl）。CodeMirror の既定のキー
 * （⌘I は外側の構文を選ぶ、⌘L は行を選ぶ）より先に並べる */
export const markdownFormatKeymap: readonly KeyBinding[] = [
  { key: 'Mod-b', run: toggleBold },
  { key: 'Mod-i', run: toggleItalic },
  { key: 'Mod-l', run: insertLink }
]
