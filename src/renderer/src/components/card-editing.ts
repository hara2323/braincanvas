import { createContext } from 'react'

/** カードを書いている状態（キャンバスがカードに渡す） */
export interface CardEditing {
  /** 書いている途中のカードの id。なければ null */
  editingId: string | null
  /** 書き終えた。中身が変わっていれば新しい中身を、変わっていなければ null を渡す */
  finish: (id: string, text: string | null) => void
}

export const CardEditingContext = createContext<CardEditing>({
  editingId: null,
  finish: () => undefined
})
