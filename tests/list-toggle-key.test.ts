import { describe, expect, it } from 'vitest'
import { isListToggleKey, type ToggleKeyEvent } from '../src/renderer/board-list/list-toggle-key'

// 何も押していない状態から、渡した値だけを変えたキー
function key(overrides: Partial<ToggleKeyEvent>): ToggleKeyEvent {
  return {
    key: '\\',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    ...overrides
  }
}

describe('isListToggleKey', () => {
  it('⌘\\ と Ctrl+\\ で開け閉めする', () => {
    expect(isListToggleKey(key({ metaKey: true }))).toBe(true)
    expect(isListToggleKey(key({ ctrlKey: true }))).toBe(true)
  })

  it('日本語のキーボードの ¥ キーでも開け閉めする', () => {
    expect(isListToggleKey(key({ key: '¥', metaKey: true }))).toBe(true)
  })

  it('⌘ も Ctrl も押していなければ、ただの文字として扱う', () => {
    expect(isListToggleKey(key({}))).toBe(false)
    expect(isListToggleKey(key({ key: '¥' }))).toBe(false)
  })

  it('⌥ や ⇧ を一緒に押したとき（⌥⌘\\ は字下げを整えるキー）は開け閉めしない', () => {
    expect(isListToggleKey(key({ metaKey: true, altKey: true }))).toBe(false)
    expect(isListToggleKey(key({ metaKey: true, shiftKey: true }))).toBe(false)
  })

  it('ほかのキーや、変換中のキーでは開け閉めしない', () => {
    expect(isListToggleKey(key({ key: ']', metaKey: true }))).toBe(false)
    expect(isListToggleKey(key({ key: 'b', metaKey: true }))).toBe(false)
    expect(isListToggleKey(key({ metaKey: true, isComposing: true }))).toBe(false)
  })
})
