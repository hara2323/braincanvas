// チェックリストの項目の始まり：リストの印（- * + か 1. 1)）、空白、[ と、チェックの 1 文字と ]
const TASK_START = /^((?:[-*+]|\d+[.)])[ \t]+\[)([ xX])\]/

/** カードの中身 text で、itemOffset から始まるチェックリストの項目のチェックを切り替えた中身を返す。
 * itemOffset は項目の始まり（リストの印の位置）。そこにチェックリストの項目がなければ null */
export function toggleTask(text: string, itemOffset: number): string | null {
  const match = TASK_START.exec(text.slice(itemOffset))
  if (match === null) return null
  const at = itemOffset + match[1].length
  const next = match[2] === ' ' ? 'x' : ' '
  return text.slice(0, at) + next + text.slice(at + 1)
}
