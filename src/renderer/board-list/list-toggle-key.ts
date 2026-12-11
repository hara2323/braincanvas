/** isListToggleKey が見るキーの値 */
export type ToggleKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'
>

/** 左の盤面の一覧を開け閉めするキー（⌘\、Windows・Linux では Ctrl+\）か。
 * 日本語のキーボードの ¥ キー（設定によって ¥ が来る）でも効かせる。
 * 押したキーの位置（code）ではなく文字（key）で見る（日本語のキーボードでは、英語の \ の位置に ] がある）。
 * ⌥ や ⇧ を一緒に押したときは除く（⌥⌘\ はカードの入力欄の字下げを整えるキー） */
export function isListToggleKey(event: ToggleKeyEvent): boolean {
  if (event.isComposing || event.altKey || event.shiftKey) return false
  if (!event.metaKey && !event.ctrlKey) return false
  return event.key === '\\' || event.key === '¥'
}
