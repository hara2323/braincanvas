import { createContext } from 'react'

/** 枠の名前を書いている状態（キャンバスが枠に渡す） */
export interface FrameEditing {
  /** 名前を書いている途中の枠の id。なければ null */
  editingId: string | null
  /** 書き終えた。名前が変わっていれば新しい名前を、変わっていなければ null を渡す */
  finish: (id: string, label: string | null) => void
}

export const FrameEditingContext = createContext<FrameEditing>({
  editingId: null,
  finish: () => undefined
})
