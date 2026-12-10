// 新しい盤面を作るときの決まり（名前の確かめと、空の盤面の中身）

// ファイル名に使えない文字。Windows で使えない文字も合わせて除く
const FORBIDDEN_CHARACTERS = ['/', '\\', ':', '*', '?', '"', '<', '>', '|']
// ファイル名の長さの上限（多くのファイルシステムで 255 バイト）
const MAX_FILE_NAME_BYTES = 255

/** 盤面の名前に問題があれば、その理由を返す。問題がなければ null。前後の空白は除いて見る */
export function boardNameProblem(name: string): string | null {
  const trimmed = name.trim()
  if (trimmed === '') return '名前を書いてください'
  const hasControl = [...trimmed].some((character) => character.charCodeAt(0) < 0x20)
  if (hasControl || FORBIDDEN_CHARACTERS.some((character) => trimmed.includes(character))) {
    return `名前に使えない文字があります（${FORBIDDEN_CHARACTERS.join(' ')}）`
  }
  if (trimmed.startsWith('.')) return '名前の先頭に「.」は使えません'
  if (new TextEncoder().encode(`${trimmed}.canvas`).length > MAX_FILE_NAME_BYTES) {
    return '名前が長すぎます'
  }
  return null
}

/** アプリが盤面ファイルを新しく書くときの字下げ（2 文字の空白） */
export const NEW_BOARD_INDENT = 2

/** 空の盤面ファイルの中身（JSON Canvas） */
export const EMPTY_BOARD_TEXT =
  JSON.stringify({ nodes: [], edges: [] }, null, NEW_BOARD_INDENT) + '\n'
