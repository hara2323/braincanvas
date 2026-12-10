/** 書いている途中の欄（カードの中身、枠の名前、線のラベル）での操作か。
 * カードの中身の欄（CodeMirror）は contenteditable で書く。
 * キーやクリップボードの操作は、書いている途中なら文字に任せる */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('textarea, input, [contenteditable="true"]') !== null
  )
}
