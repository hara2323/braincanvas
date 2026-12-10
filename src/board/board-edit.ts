// 盤面ファイルの書き換え。画面での編集を「どこをどう変えたか」の並びで受け取り、ファイルのその所だけを書き換える。
// 扱わない種類のノードや知らない項目は、そのまま残す

type JsonObject = Record<string, unknown>

/** ノードの位置と大きさを変える */
export interface SetGeometryEdit {
  type: 'set-geometry'
  id: string
  x: number
  y: number
  width: number
  height: number
}

export type BoardEdit = SetGeometryEdit

/** 盤面ファイルの文字列に編集を当てた文字列を返す。JSON として読めなければ例外を投げる */
export function applyBoardEdits(source: string, edits: BoardEdit[]): string {
  const json: unknown = JSON.parse(source)
  if (!isObject(json)) throw new Error('盤面ファイルの中身がオブジェクトではない')
  const nodes = Array.isArray(json.nodes) ? json.nodes.filter(isObject) : []
  for (const edit of edits) {
    // 見つからないノード（外で消されたものなど）への編集は捨てる
    const node = nodes.find((candidate) => candidate.id === edit.id)
    if (node === undefined) continue
    // 座標と大きさは整数で持つ
    node.x = Math.round(edit.x)
    node.y = Math.round(edit.y)
    node.width = Math.round(edit.width)
    node.height = Math.round(edit.height)
  }
  return stringifyLike(source, json)
}

/** 画面から届いた値を編集の並びにする。形が違えば例外を投げる */
export function toBoardEdits(value: unknown): BoardEdit[] {
  if (!Array.isArray(value)) throw new Error('編集が配列ではない')
  return value.map((item): BoardEdit => {
    if (
      isObject(item) &&
      item.type === 'set-geometry' &&
      typeof item.id === 'string' &&
      [item.x, item.y, item.width, item.height].every(isFiniteNumber)
    ) {
      return {
        type: 'set-geometry',
        id: item.id,
        x: item.x as number,
        y: item.y as number,
        width: item.width as number,
        height: item.height as number
      }
    }
    throw new Error('知らない形の編集')
  })
}

/** 元のファイルに合わせて書く（字下げがタブかどうか、最後の改行の有無） */
function stringifyLike(source: string, json: JsonObject): string {
  const indent = /^\t/m.test(source) ? '\t' : 2
  return JSON.stringify(json, null, indent) + (source.endsWith('\n') ? '\n' : '')
}

function isFiniteNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
