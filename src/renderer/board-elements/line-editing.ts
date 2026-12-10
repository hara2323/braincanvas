import { createContext } from 'react'

/** 線のラベルを書いている状態（キャンバスが線に渡す） */
export interface LineEditing {
  /** ラベルを書いている途中の線の id。なければ null */
  editingId: string | null
  /** 書き終えた。ラベルが変わっていれば新しいラベルを、変わっていなければ null を渡す */
  finish: (id: string, label: string | null) => void
}

export const LineEditingContext = createContext<LineEditing>({
  editingId: null,
  finish: () => undefined
})
