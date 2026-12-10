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

/** カードを足す。nodes の並びの末尾（一番上）に置く */
export interface AddCardEdit {
  type: 'add-card'
  id: string
  text: string
  x: number
  y: number
  width: number
  height: number
}

/** カードの中身（Markdown）を変える */
export interface SetTextEdit {
  type: 'set-text'
  id: string
  text: string
}

/** ノードを消す。そのノードにつながる線も一緒に消す */
export interface RemoveNodeEdit {
  type: 'remove-node'
  id: string
}

export type BoardEdit = SetGeometryEdit | AddCardEdit | SetTextEdit | RemoveNodeEdit

/** 盤面ファイルの文字列に編集を当てた文字列を返す。JSON として読めなければ例外を投げる */
export function applyBoardEdits(source: string, edits: BoardEdit[]): string {
  const json: unknown = JSON.parse(source)
  if (!isObject(json)) throw new Error('盤面ファイルの中身がオブジェクトではない')
  const findNode = (id: string): JsonObject | undefined =>
    Array.isArray(json.nodes)
      ? json.nodes.find((node): node is JsonObject => isObject(node) && node.id === id)
      : undefined
  for (const edit of edits) {
    switch (edit.type) {
      case 'set-geometry': {
        // 見つからないノード（外で消されたものなど）への編集は捨てる
        const node = findNode(edit.id)
        if (node !== undefined) Object.assign(node, roundGeometry(edit))
        break
      }
      case 'add-card': {
        if (findNode(edit.id) !== undefined) throw new Error('同じ id のノードがもうある')
        if (!Array.isArray(json.nodes)) json.nodes = []
        ;(json.nodes as unknown[]).push({
          id: edit.id,
          type: 'text',
          text: edit.text,
          ...roundGeometry(edit)
        })
        break
      }
      case 'set-text': {
        // カード以外や、見つからないノードへの編集は捨てる
        const node = findNode(edit.id)
        if (node?.type === 'text') node.text = edit.text
        break
      }
      case 'remove-node': {
        if (Array.isArray(json.nodes)) {
          json.nodes = json.nodes.filter((node) => !(isObject(node) && node.id === edit.id))
        }
        if (Array.isArray(json.edges)) {
          json.edges = json.edges.filter(
            (line) => !(isObject(line) && (line.fromNode === edit.id || line.toNode === edit.id))
          )
        }
        break
      }
    }
  }
  return stringifyLike(source, json)
}

/** 画面から届いた値を編集の並びにする。形が違えば例外を投げる */
export function toBoardEdits(value: unknown): BoardEdit[] {
  if (!Array.isArray(value)) throw new Error('編集が配列ではない')
  return value.map((item): BoardEdit => {
    if (isObject(item) && typeof item.id === 'string') {
      const { id } = item
      if (item.type === 'set-geometry' && hasGeometry(item)) {
        return { type: 'set-geometry', id, ...pickGeometry(item) }
      }
      if (item.type === 'add-card' && typeof item.text === 'string' && hasGeometry(item)) {
        return { type: 'add-card', id, text: item.text, ...pickGeometry(item) }
      }
      if (item.type === 'set-text' && typeof item.text === 'string') {
        return { type: 'set-text', id, text: item.text }
      }
      if (item.type === 'remove-node') return { type: 'remove-node', id }
    }
    throw new Error('知らない形の編集')
  })
}

/** 新しいノードの id。JSON Canvas の見本に合わせて 16 桁の 16 進数にし、使っている id と重ならないものを返す */
export function createNodeId(usedIds: ReadonlySet<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(8))
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (!usedIds.has(id)) return id
  }
}

interface Geometry {
  x: number
  y: number
  width: number
  height: number
}

/** 座標と大きさは整数で持つ */
function roundGeometry({ x, y, width, height }: Geometry): Geometry {
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

function hasGeometry(item: JsonObject): boolean {
  return [item.x, item.y, item.width, item.height].every(isFiniteNumber)
}

function pickGeometry(item: JsonObject): Geometry {
  return {
    x: item.x as number,
    y: item.y as number,
    width: item.width as number,
    height: item.height as number
  }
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
