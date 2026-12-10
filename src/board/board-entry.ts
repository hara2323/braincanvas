// 盤面の一覧に出す情報。中核（main）が探して、画面（renderer）が並べる

/** 一覧の 1 行 */
export interface BoardEntry {
  /** 盤面の名前（ファイル名から .canvas を除いたもの） */
  name: string
  /** 置き場所（.braincanvas/）がある場所。開いたフォルダからの相対パスで、直下なら空 */
  folder: string
  /** 盤面ファイルの絶対パス */
  path: string
  /** 更新した時刻（ミリ秒） */
  modifiedAt: number
}

/** 開いたフォルダと、その中の盤面（更新が新しい順） */
export interface OpenedFolder {
  root: string
  boards: BoardEntry[]
}
