// 盤面ファイルの書き換え。画面での編集を「どこをどう変えたか」の並びで受け取り、ファイルのその所だけを書き換える。
// 扱わない種類のノードや知らない項目は、そのまま残す

import { isCanvasColor, type CanvasColor, type LineEnd } from './board-model'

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

/** 枠を足す。今ある枠のうち一番後ろの枠のすぐ後（枠の中で一番上）に置く。枠がなければ先頭に置く。
 * 名前が空白だけなら名前の項目は書かない */
export interface AddFrameEdit {
  type: 'add-frame'
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
}

/** 枠の名前を変える。空白だけなら名前を消す */
export interface SetFrameLabelEdit {
  type: 'set-frame-label'
  id: string
  label: string
}

/** カードか枠の色を変える。null なら色を消す */
export interface SetNodeColorEdit {
  type: 'set-node-color'
  id: string
  color: CanvasColor | null
}

/** 線の色を変える。null なら色を消す */
export interface SetLineColorEdit {
  type: 'set-line-color'
  id: string
  color: CanvasColor | null
}

/** 重なりの順で、ノードを一番上（front）、1 つ上（forward）、1 つ下（backward）、一番下（back）に移す。
 * 移し方は moveInStack。1 つ上げ下げするときは、ファイルの位置と大きさで重なりを見る */
export interface MoveNodesEdit {
  type: 'move-nodes'
  ids: string[]
  to: StackMove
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

/** 線を消す */
export interface RemoveLineEdit {
  type: 'remove-line'
  id: string
}

/** 線を足す。端の形は JSON Canvas の既定（始まりはなし、終わりは矢印）にする。
 * 辺は書かず、表示するときに向き合う辺を選ぶ */
export interface AddLineEdit {
  type: 'add-line'
  id: string
  fromNode: string
  toNode: string
}

/** 線の両端の形（矢印かなしか）を変える */
export interface SetLineEndsEdit {
  type: 'set-line-ends'
  id: string
  fromEnd: LineEnd
  toEnd: LineEnd
}

/** 線のラベルを変える。空白だけならラベルを消す */
export interface SetLineLabelEdit {
  type: 'set-line-label'
  id: string
  label: string
}

export type BoardEdit =
  | SetGeometryEdit
  | AddCardEdit
  | AddFrameEdit
  | SetFrameLabelEdit
  | SetNodeColorEdit
  | SetLineColorEdit
  | MoveNodesEdit
  | SetTextEdit
  | RemoveNodeEdit
  | AddLineEdit
  | RemoveLineEdit
  | SetLineEndsEdit
  | SetLineLabelEdit

export type StackMove = 'front' | 'forward' | 'backward' | 'back'

const STACK_MOVES: readonly unknown[] = [
  'front',
  'forward',
  'backward',
  'back'
] satisfies StackMove[]

/** 重なりの順（並び。後ろほど上に出る）で、moving のノードを移した並びを返す。
 * 枠は枠どうし、カード（枠でないもの）はカードどうしの中で移す。
 * 一番上（front）・一番下（back）：移すものどうしの順は変えない。枠の一番上は最後の枠のすぐ後、
 * カードの一番下は最初のカードのすぐ前にする。こうすると、仕様どおり並びの順に重ねるアプリでも、枠がカードを隠さない。
 * 1 つ上（forward）・1 つ下（backward）：同じ種類で重なっているもの（overlaps）のうち、
 * 一番近いもののすぐ上かすぐ下に移す。重なっているものがなければ動かさない */
export function moveInStack<T>(
  items: readonly T[],
  moving: (item: T) => boolean,
  to: StackMove,
  isFrame: (item: T) => boolean,
  overlaps: (a: T, b: T) => boolean
): T[] {
  if (to === 'forward' || to === 'backward') {
    return stepInStack(items, moving, to === 'forward', isFrame, overlaps)
  }
  const result = items.filter((item) => !moving(item))
  const frames = items.filter((item) => moving(item) && isFrame(item))
  const cards = items.filter((item) => moving(item) && !isFrame(item))
  const frameIndex = to === 'front' ? result.findLastIndex(isFrame) + 1 : 0
  result.splice(frameIndex, 0, ...frames)
  const firstCard = result.findIndex((item) => !isFrame(item))
  const cardIndex = to === 'front' || firstCard === -1 ? result.length : firstCard
  result.splice(cardIndex, 0, ...cards)
  return result
}

/** moveInStack の 1 つ上げ下げ。上げるときは上のものから、下げるときは下のものから 1 つずつ移す。
 * 先に移した選んだもののうち、重なっているものは越えないので、選んだものどうしの重なりの順は変わらない */
function stepInStack<T>(
  items: readonly T[],
  moving: (item: T) => boolean,
  up: boolean,
  isFrame: (item: T) => boolean,
  overlaps: (a: T, b: T) => boolean
): T[] {
  // 同じ値が並びに 2 つあっても位置で見分けられるよう、包んで扱う
  const result = items.map((item) => ({ item, moving: moving(item), frame: isFrame(item) }))
  for (const frame of [true, false]) {
    const selected = result.filter((entry) => entry.moving && entry.frame === frame)
    if (up) selected.reverse()
    const placed: typeof result = []
    for (const entry of selected) {
      const from = result.indexOf(entry)
      result.splice(from, 1)
      const passes = (other: (typeof result)[number]): boolean =>
        !other.moving && other.frame === frame && overlaps(entry.item, other.item)
      // 重なっているものがなければ元の位置に戻す
      let to = from
      if (up) {
        const next = result.findIndex((other, index) => index >= from && passes(other))
        if (next !== -1) to = next + 1
      } else {
        const next = result.findLastIndex((other, index) => index < from && passes(other))
        if (next !== -1) to = next
      }
      const blockers = placed
        .filter((other) => overlaps(entry.item, other.item))
        .map((other) => result.indexOf(other))
      if (blockers.length > 0) {
        to = up ? Math.min(to, ...blockers) : Math.max(to, Math.max(...blockers) + 1)
      }
      result.splice(to, 0, entry)
      placed.push(entry)
    }
  }
  return result.map((entry) => entry.item)
}

/** 2 つの四角が重なっているか。辺が触れているだけなら重ならない */
export function boxesOverlap(a: Geometry, b: Geometry): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

// 線の端の形の既定（JSON Canvas）。既定と同じ値は書かずに項目を消す
const DEFAULT_FROM_END: LineEnd = 'none'
const DEFAULT_TO_END: LineEnd = 'arrow'

/** 盤面ファイルの文字列に編集を当てた文字列を返す。JSON として読めなければ例外を投げる */
export function applyBoardEdits(source: string, edits: BoardEdit[]): string {
  const json: unknown = JSON.parse(source)
  if (!isObject(json)) throw new Error('盤面ファイルの中身がオブジェクトではない')
  const findNode = (id: string): JsonObject | undefined =>
    Array.isArray(json.nodes)
      ? json.nodes.find((node): node is JsonObject => isObject(node) && node.id === id)
      : undefined
  const findLine = (id: string): JsonObject | undefined =>
    Array.isArray(json.edges)
      ? json.edges.find((line): line is JsonObject => isObject(line) && line.id === id)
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
      case 'add-frame': {
        if (findNode(edit.id) !== undefined) throw new Error('同じ id のノードがもうある')
        if (!Array.isArray(json.nodes)) json.nodes = []
        const nodes = json.nodes as unknown[]
        const lastFrame = nodes.findLastIndex((node) => isObject(node) && node.type === 'group')
        nodes.splice(lastFrame + 1, 0, {
          id: edit.id,
          type: 'group',
          ...(edit.label.trim() === '' ? {} : { label: edit.label }),
          ...roundGeometry(edit)
        })
        break
      }
      case 'set-frame-label': {
        // 枠以外や、見つからないノードへの編集は捨てる
        const node = findNode(edit.id)
        if (node?.type === 'group') {
          setOrDelete(node, 'label', edit.label.trim() === '' ? undefined : edit.label)
        }
        break
      }
      case 'set-node-color': {
        const node = findNode(edit.id)
        if (node !== undefined) setOrDelete(node, 'color', edit.color ?? undefined)
        break
      }
      case 'set-line-color': {
        const line = findLine(edit.id)
        if (line !== undefined) setOrDelete(line, 'color', edit.color ?? undefined)
        break
      }
      case 'move-nodes': {
        if (!Array.isArray(json.nodes)) break
        const ids = new Set(edit.ids)
        // 位置か大きさが数でないノードは、どれとも重ならないとみなす
        const boxOf = (node: unknown): Geometry | undefined =>
          isObject(node) && hasGeometry(node) ? pickGeometry(node) : undefined
        json.nodes = moveInStack(
          json.nodes,
          (node) => isObject(node) && typeof node.id === 'string' && ids.has(node.id),
          edit.to,
          (node) => isObject(node) && node.type === 'group',
          (a, b) => {
            const boxA = boxOf(a)
            const boxB = boxOf(b)
            return boxA !== undefined && boxB !== undefined && boxesOverlap(boxA, boxB)
          }
        )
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
      case 'add-line': {
        if (findLine(edit.id) !== undefined) throw new Error('同じ id の線がもうある')
        if (!Array.isArray(json.edges)) json.edges = []
        ;(json.edges as unknown[]).push({
          id: edit.id,
          fromNode: edit.fromNode,
          toNode: edit.toNode
        })
        break
      }
      case 'remove-line': {
        if (Array.isArray(json.edges)) {
          json.edges = json.edges.filter((line) => !(isObject(line) && line.id === edit.id))
        }
        break
      }
      case 'set-line-ends': {
        // 見つからない線への編集は捨てる
        const line = findLine(edit.id)
        if (line === undefined) break
        setOrDelete(line, 'fromEnd', edit.fromEnd === DEFAULT_FROM_END ? undefined : edit.fromEnd)
        setOrDelete(line, 'toEnd', edit.toEnd === DEFAULT_TO_END ? undefined : edit.toEnd)
        break
      }
      case 'set-line-label': {
        const line = findLine(edit.id)
        if (line !== undefined) {
          setOrDelete(line, 'label', edit.label.trim() === '' ? undefined : edit.label)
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
    if (
      isObject(item) &&
      item.type === 'move-nodes' &&
      Array.isArray(item.ids) &&
      item.ids.every((id) => typeof id === 'string') &&
      STACK_MOVES.includes(item.to)
    ) {
      return { type: 'move-nodes', ids: item.ids as string[], to: item.to as StackMove }
    }
    if (isObject(item) && typeof item.id === 'string') {
      const { id } = item
      if (item.type === 'set-geometry' && hasGeometry(item)) {
        return { type: 'set-geometry', id, ...pickGeometry(item) }
      }
      if (item.type === 'add-card' && typeof item.text === 'string' && hasGeometry(item)) {
        return { type: 'add-card', id, text: item.text, ...pickGeometry(item) }
      }
      if (item.type === 'add-frame' && typeof item.label === 'string' && hasGeometry(item)) {
        return { type: 'add-frame', id, label: item.label, ...pickGeometry(item) }
      }
      if (item.type === 'set-frame-label' && typeof item.label === 'string') {
        return { type: 'set-frame-label', id, label: item.label }
      }
      if (
        (item.type === 'set-node-color' || item.type === 'set-line-color') &&
        (item.color === null || isCanvasColor(item.color))
      ) {
        return { type: item.type, id, color: item.color }
      }
      if (item.type === 'set-text' && typeof item.text === 'string') {
        return { type: 'set-text', id, text: item.text }
      }
      if (item.type === 'remove-node') return { type: 'remove-node', id }
      if (item.type === 'remove-line') return { type: 'remove-line', id }
      if (
        item.type === 'add-line' &&
        typeof item.fromNode === 'string' &&
        typeof item.toNode === 'string'
      ) {
        return { type: 'add-line', id, fromNode: item.fromNode, toNode: item.toNode }
      }
      if (item.type === 'set-line-ends' && isLineEnd(item.fromEnd) && isLineEnd(item.toEnd)) {
        return { type: 'set-line-ends', id, fromEnd: item.fromEnd, toEnd: item.toEnd }
      }
      if (item.type === 'set-line-label' && typeof item.label === 'string') {
        return { type: 'set-line-label', id, label: item.label }
      }
    }
    throw new Error('知らない形の編集')
  })
}

/** 新しいノードや線の id。JSON Canvas の見本に合わせて 16 桁の 16 進数にし、使っている id と重ならないものを返す */
export function createId(usedIds: ReadonlySet<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(8))
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (!usedIds.has(id)) return id
  }
}

export interface Geometry {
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

/** 値があれば項目に書き、なければ項目を消す */
function setOrDelete(target: JsonObject, key: string, value: string | undefined): void {
  if (value === undefined) delete target[key]
  else target[key] = value
}

function isLineEnd(value: unknown): value is LineEnd {
  return value === 'none' || value === 'arrow'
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
