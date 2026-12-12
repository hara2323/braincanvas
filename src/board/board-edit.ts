// 盤面ファイルの書き換え。画面での編集を「どこをどう変えたか」の並びで受け取り、ファイルのその所だけを書き換える。
// 扱わない種類のノードや知らない項目は、そのまま残す

import { NEW_BOARD_INDENT } from './board-create'
import {
  hasColumns,
  isCanvasColor,
  layoutColumns,
  readFrameLayout,
  type CanvasColor,
  type FrameLayout,
  type LineEnd
} from './board-model'

/** ファイルの中の JSON のオブジェクト（ノードや線）。アプリが扱わない項目もそのまま持つ */
export type JsonObject = Record<string, unknown>

/** ノードの位置と大きさを変える */
export interface SetGeometryEdit {
  type: 'set-geometry'
  id: string
  x: number
  y: number
  width: number
  height: number
}

/** アプリが置いたノード（Claude が座標を書かなかったか、`"frame"` で枠を指したもの）の位置と大きさを書き、
 * `"frame"` の項目を消す（枠の指定は果たしたので、ファイルを JSON Canvas の形に戻す） */
export interface PlaceNodeEdit {
  type: 'place-node'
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
 * 名前が空白だけなら名前の項目は書かない。layout（並べ方）があれば書く */
export interface AddFrameEdit {
  type: 'add-frame'
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  layout?: FrameLayout
}

/** 枠の名前を変える。空白だけなら名前を消す */
export interface SetFrameLabelEdit {
  type: 'set-frame-label'
  id: string
  label: string
}

/** 枠の並べ方（`"layout"`）を書く。null なら項目を消す */
export interface SetFrameLayoutEdit {
  type: 'set-frame-layout'
  id: string
  layout: FrameLayout | null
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

/** ノードを消す。そのノードにつながる線も一緒に消す。
 * expect は、取り消しで足したものを消すときの、足した直後の形。今の形がこれと違うか、線がつながっていれば
 * （自分の操作の後に外から変わったので）消さない。外で消されていれば何もしない。
 * ignore は expect と比べない項目（位置・大きさと "frame" だけ）。Claude が座標を書かずに足したノードは、
 * アプリが置いて位置と大きさを書き、"frame" を消すので、外からの変更を戻すときはそれらを比べない */
export interface RemoveNodeEdit {
  type: 'remove-node'
  id: string
  expect?: JsonObject
  ignore?: string[]
}

/** 線を消す。expect は RemoveNodeEdit と同じ（今の形が違えば消さない） */
export interface RemoveLineEdit {
  type: 'remove-line'
  id: string
  expect?: JsonObject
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

/** 消したノードを、ファイルの元の位置（index）に元のまま戻す（取り消し用）。
 * 同じ id のノードがあれば（外で足されたので）戻さない */
export interface RestoreNodeEdit {
  type: 'restore-node'
  node: JsonObject
  index: number
}

/** 消した線を、ファイルの元の位置（index）に元のまま戻す（取り消し用）。
 * 同じ id の線があるときや、両端のノードがないとき（外で足された・消された）は戻さない */
export interface RestoreLineEdit {
  type: 'restore-line'
  line: JsonObject
  index: number
}

/** 項目の値。set はある項目とその値、unset はない項目 */
export interface FieldValues {
  set: JsonObject
  unset: string[]
}

/** ノードか線の項目を前の値に戻す（取り消し用）。set の項目は書き、unset の項目は消す。
 * そのあと項目の並びを order の順にする（ファイルの中身を文字どおり元に戻すため）。
 * expect は自分の操作の直後の値。今の値がこれと違う項目は、外から変わったので戻さない */
export interface RestoreFieldsEdit extends FieldValues {
  type: 'restore-fields'
  target: 'node' | 'line'
  id: string
  order: string[]
  expect: FieldValues
}

/** ノードか線を、前の形（item）にそっくり戻す（外からの変更の取り消し用。取り消しで戻せる項目のほかに、
 * 線の両端や知らない項目なども変わっていたとき）。ファイルの中の位置は変えない。
 * expect は変わった直後の形。今の形がこれと違うか、外で消されていれば（その後に変わったので）戻さない */
export interface ReplaceItemEdit {
  type: 'replace-item'
  target: 'node' | 'line'
  item: JsonObject
  expect: JsonObject
}

/** 重なりの順を前の並びに戻す（取り消し用）。ids にあるノードだけを、今いる位置の中で ids の順に並べ替える。
 * expect は自分の操作の直後の並び。今の並びがこれと違えば（外から並べ替えられたので）戻さない。
 * 比べるのは両方にあるノードだけ（外で足されたもの・消されたものは比べない） */
export interface RestoreOrderEdit {
  type: 'restore-order'
  ids: string[]
  expect: string[]
}

export type BoardEdit =
  | SetGeometryEdit
  | PlaceNodeEdit
  | AddCardEdit
  | AddFrameEdit
  | SetFrameLabelEdit
  | SetFrameLayoutEdit
  | SetNodeColorEdit
  | SetLineColorEdit
  | MoveNodesEdit
  | SetTextEdit
  | RemoveNodeEdit
  | AddLineEdit
  | RemoveLineEdit
  | SetLineEndsEdit
  | SetLineLabelEdit
  | RestoreNodeEdit
  | RestoreLineEdit
  | RestoreFieldsEdit
  | ReplaceItemEdit
  | RestoreOrderEdit

/** 編集を当てた結果 */
export interface EditResult {
  /** 当てた編集を元に戻す編集（取り消し用） */
  undo: BoardEdit[]
  /** 取り消し用の編集のうち、自分の操作の後に外から変わっていたため当てなかった所があったか */
  skipped: boolean
}

// 取り消しで前の値に戻せる項目
export const RESTORABLE_KEYS: readonly string[] = [
  'x',
  'y',
  'width',
  'height',
  'text',
  'label',
  'color',
  'layout',
  'fromEnd',
  'toEnd'
]
export const GEOMETRY_KEYS: readonly string[] = ['x', 'y', 'width', 'height']
// アプリが置いたときに書き換える項目（RemoveNodeEdit の ignore に書けるもの）
export const PLACED_KEYS: readonly string[] = [...GEOMETRY_KEYS, 'frame']
// 取り消しで一緒に扱う項目（位置、大きさ、線の両端の形）。どれかが変われば全部を戻す編集に入れ、
// どれかが外から変わっていれば全部を戻さない（誰も選んでいない組み合わせを作らないため）
const FIELD_GROUPS: readonly (readonly string[])[] = [
  ['x', 'y'],
  ['width', 'height'],
  ['fromEnd', 'toEnd']
]

/** key と一緒に扱う項目（key を含む） */
export function fieldGroup(key: string): readonly string[] {
  return FIELD_GROUPS.find((group) => group.includes(key)) ?? [key]
}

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
  const rest = items.filter((item) => !moving(item))
  // 一番上は、足すときと同じ位置
  if (to === 'front') return insertInStack(rest, items.filter(moving), isFrame)
  const frames = items.filter((item) => moving(item) && isFrame(item))
  const cards = items.filter((item) => moving(item) && !isFrame(item))
  const result = [...frames, ...rest]
  const firstCard = result.findIndex((item) => !isFrame(item))
  result.splice(firstCard === -1 ? result.length : firstCard, 0, ...cards)
  return result
}

/** 足すノード（added）を並びに入れた並びを返す。枠は最後の枠のすぐ後（枠がなければ先頭）、
 * カード（枠でないもの）は末尾に、added の順のまま入れる。足したものはそれぞれの種類の中で一番上に出る。
 * 画面で足す・貼るときも、ファイルに書くときも、この決まりで入れる */
export function insertInStack<T>(
  items: readonly T[],
  added: readonly T[],
  isFrame: (item: T) => boolean
): T[] {
  const result = [...items]
  result.splice(result.findLastIndex(isFrame) + 1, 0, ...added.filter(isFrame))
  result.push(...added.filter((item) => !isFrame(item)))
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

/** outer が inner をすっかり囲んでいるか（辺が重なっていてもよい） */
export function boxContains(outer: Geometry, inner: Geometry): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

// 線の端の形の既定（JSON Canvas）。既定と同じ値は書かずに項目を消す
const DEFAULT_FROM_END: LineEnd = 'none'
const DEFAULT_TO_END: LineEnd = 'arrow'

/** 盤面ファイルの文字列に編集を当てた文字列を返す。JSON として読めなければ例外を投げる */
export function applyBoardEdits(source: string, edits: BoardEdit[]): string {
  return applyBoardEditsWithUndo(source, edits).text
}

/** 盤面ファイルの文字列に編集を当てた文字列と、当てた編集を元に戻す編集（取り消し用）を返す。
 * 戻す編集は、編集が変えた所だけを前の値に戻す。見つからないものへの編集は捨て、戻す編集も作らない。
 * 取り消し用の編集は、自分の操作の後に外から変わった所には当てない（skipped で知らせる）。
 * JSON として読めなければ例外を投げる */
export function applyBoardEditsWithUndo(
  source: string,
  edits: BoardEdit[]
): EditResult & { text: string } {
  const json: unknown = JSON.parse(source)
  if (!isObject(json)) throw new Error('盤面ファイルの中身がオブジェクトではない')
  const wasEmpty = isEmptyBoard(json)
  let skipped = false
  const skip = (): void => {
    skipped = true
  }
  // 後の編集から順に戻す
  const undo = edits
    .map((edit) => applyEdit(json, edit, skip))
    .reverse()
    .flat()
  return { text: stringifyLike(source, json, wasEmpty), undo, skipped }
}

/** 編集を 1 つ当て、それを元に戻す編集を返す。取り消し用の編集を外から変わった所に当てなかったら skip を呼ぶ */
function applyEdit(json: JsonObject, edit: BoardEdit, skip: () => void): BoardEdit[] {
  const list = (key: 'nodes' | 'edges'): unknown[] | undefined =>
    Array.isArray(json[key]) ? (json[key] as unknown[]) : undefined
  const ensureList = (key: 'nodes' | 'edges'): unknown[] => {
    if (!Array.isArray(json[key])) json[key] = []
    return json[key] as unknown[]
  }
  const findIn = (key: 'nodes' | 'edges', id: unknown): JsonObject | undefined =>
    list(key)?.find((item): item is JsonObject => isObject(item) && item.id === id)
  const findNode = (id: unknown): JsonObject | undefined => findIn('nodes', id)
  const findLine = (id: unknown): JsonObject | undefined => findIn('edges', id)
  // 合うものを消し、消したものとその元の位置を返す
  const removeWhere = (
    key: 'nodes' | 'edges',
    match: (item: JsonObject) => boolean
  ): { item: JsonObject; index: number }[] => {
    const items = list(key)
    if (items === undefined) return []
    const removed = items.flatMap((item, index) =>
      isObject(item) && match(item) ? [{ item, index }] : []
    )
    json[key] = items.filter((item) => !(isObject(item) && match(item)))
    return removed
  }
  const nodeOrder = (): string[] =>
    (list('nodes') ?? []).flatMap((node) =>
      isObject(node) && typeof node.id === 'string' ? [node.id] : []
    )

  switch (edit.type) {
    case 'set-geometry': {
      // 見つからないノード（外で消されたものなど）への編集は捨てる
      const node = findNode(edit.id)
      if (node === undefined) return []
      return changeFields('node', node, GEOMETRY_KEYS, () =>
        Object.assign(node, roundGeometry(edit))
      )
    }
    case 'place-node': {
      const node = findNode(edit.id)
      if (node === undefined) return []
      // 置いた結果は ⌘Z の記録に入れないので、戻す編集は位置と大きさの分だけ作る（"frame" は戻せる項目ではない）
      return changeFields('node', node, GEOMETRY_KEYS, () => {
        Object.assign(node, roundGeometry(edit))
        delete node.frame
      })
    }
    case 'add-card': {
      if (findNode(edit.id) !== undefined) throw new Error('同じ id のノードがもうある')
      const card = { id: edit.id, type: 'text', text: edit.text, ...roundGeometry(edit) }
      json.nodes = insertInStack(ensureList('nodes'), [card], isGroupNode)
      return [{ type: 'remove-node', id: edit.id, expect: structuredClone(card) }]
    }
    case 'add-frame': {
      if (findNode(edit.id) !== undefined) throw new Error('同じ id のノードがもうある')
      const frame = {
        id: edit.id,
        type: 'group',
        ...(edit.label.trim() === '' ? {} : { label: edit.label }),
        ...roundGeometry(edit),
        ...(edit.layout === undefined ? {} : { layout: layoutJson(edit.layout) })
      }
      json.nodes = insertInStack(ensureList('nodes'), [frame], isGroupNode)
      return [{ type: 'remove-node', id: edit.id, expect: structuredClone(frame) }]
    }
    case 'set-frame-label': {
      // 枠以外や、見つからないノードへの編集は捨てる
      const node = findNode(edit.id)
      if (node?.type !== 'group') return []
      return changeFields('node', node, ['label'], () =>
        setOrDelete(node, 'label', edit.label.trim() === '' ? undefined : edit.label)
      )
    }
    case 'set-frame-layout': {
      const node = findNode(edit.id)
      if (node?.type !== 'group') return []
      return changeFields('node', node, ['layout'], () => {
        if (edit.layout === null) delete node.layout
        else node.layout = layoutJson(edit.layout)
      })
    }
    case 'set-node-color': {
      const node = findNode(edit.id)
      if (node === undefined) return []
      return changeFields('node', node, ['color'], () =>
        setOrDelete(node, 'color', edit.color ?? undefined)
      )
    }
    case 'set-line-color': {
      const line = findLine(edit.id)
      if (line === undefined) return []
      return changeFields('line', line, ['color'], () =>
        setOrDelete(line, 'color', edit.color ?? undefined)
      )
    }
    case 'move-nodes': {
      const nodes = list('nodes')
      if (nodes === undefined) return []
      const before = nodeOrder()
      const ids = new Set(edit.ids)
      // 位置か大きさが数でないノードは、どれとも重ならないとみなす
      const boxOf = (node: unknown): Geometry | undefined =>
        isObject(node) && hasGeometry(node) ? pickGeometry(node) : undefined
      json.nodes = moveInStack(
        nodes,
        (node) => isObject(node) && typeof node.id === 'string' && ids.has(node.id),
        edit.to,
        isGroupNode,
        (a, b) => {
          const boxA = boxOf(a)
          const boxB = boxOf(b)
          return boxA !== undefined && boxB !== undefined && boxesOverlap(boxA, boxB)
        }
      )
      return [{ type: 'restore-order', ids: before, expect: nodeOrder() }]
    }
    case 'set-text': {
      // カード以外や、見つからないノードへの編集は捨てる
      const node = findNode(edit.id)
      if (node?.type !== 'text') return []
      return changeFields('node', node, ['text'], () => {
        node.text = edit.text
      })
    }
    case 'remove-node': {
      if (edit.expect !== undefined) {
        // 取り消しで足したものを消す。外で消されていればそれでよい。
        // 足した後に外から変わったか、外から線がつながったものは消さない
        const node = findNode(edit.id)
        if (node === undefined) return []
        const attached = list('edges')?.some(
          (line) => isObject(line) && (line.fromNode === edit.id || line.toNode === edit.id)
        )
        const ignore = edit.ignore ?? []
        if (!sameJson(omitKeys(node, ignore), omitKeys(edit.expect, ignore)) || attached === true) {
          skip()
          return []
        }
      }
      // ノードと、それにつながる線を消す。戻すときはノードを先に戻す
      const nodes = removeWhere('nodes', (node) => node.id === edit.id)
      const lines = removeWhere(
        'edges',
        (line) => line.fromNode === edit.id || line.toNode === edit.id
      )
      return [
        ...nodes.map(({ item, index }): BoardEdit => ({ type: 'restore-node', node: item, index })),
        ...lines.map(({ item, index }): BoardEdit => ({ type: 'restore-line', line: item, index }))
      ]
    }
    case 'add-line': {
      if (findLine(edit.id) !== undefined) throw new Error('同じ id の線がもうある')
      const line = { id: edit.id, fromNode: edit.fromNode, toNode: edit.toNode }
      ensureList('edges').push(line)
      return [{ type: 'remove-line', id: edit.id, expect: structuredClone(line) }]
    }
    case 'remove-line': {
      if (edit.expect !== undefined) {
        // 取り消しで足した線を消す。外で消されていればそれでよい。足した後に外から変わったものは消さない
        const line = findLine(edit.id)
        if (line === undefined) return []
        if (!sameJson(line, edit.expect)) {
          skip()
          return []
        }
      }
      return removeWhere('edges', (line) => line.id === edit.id).map(
        ({ item, index }): BoardEdit => ({ type: 'restore-line', line: item, index })
      )
    }
    case 'set-line-ends': {
      // 見つからない線への編集は捨てる
      const line = findLine(edit.id)
      if (line === undefined) return []
      return changeFields('line', line, ['fromEnd', 'toEnd'], () => {
        setOrDelete(line, 'fromEnd', edit.fromEnd === DEFAULT_FROM_END ? undefined : edit.fromEnd)
        setOrDelete(line, 'toEnd', edit.toEnd === DEFAULT_TO_END ? undefined : edit.toEnd)
      })
    }
    case 'set-line-label': {
      const line = findLine(edit.id)
      if (line === undefined) return []
      return changeFields('line', line, ['label'], () =>
        setOrDelete(line, 'label', edit.label.trim() === '' ? undefined : edit.label)
      )
    }
    case 'restore-node': {
      const { id } = edit.node
      if (typeof id !== 'string') return []
      // 外で同じ id のノードが足されていたら戻さない
      if (findNode(id) !== undefined) {
        skip()
        return []
      }
      const nodes = ensureList('nodes')
      nodes.splice(Math.min(edit.index, nodes.length), 0, edit.node)
      return [{ type: 'remove-node', id, expect: structuredClone(edit.node) }]
    }
    case 'restore-line': {
      const { id, fromNode, toNode } = edit.line
      if (typeof id !== 'string') return []
      // 外で同じ id の線が足されたか、端のノードが消されていたら戻さない
      const blocked =
        findLine(id) !== undefined ||
        findNode(fromNode) === undefined ||
        findNode(toNode) === undefined
      if (blocked) {
        skip()
        return []
      }
      const lines = ensureList('edges')
      lines.splice(Math.min(edit.index, lines.length), 0, edit.line)
      return [{ type: 'remove-line', id, expect: structuredClone(edit.line) }]
    }
    case 'restore-fields': {
      const target = edit.target === 'node' ? findNode(edit.id) : findLine(edit.id)
      // 外で消されていたら戻せない
      if (target === undefined) {
        skip()
        return []
      }
      // 自分の操作の直後から、外で変わった項目は戻さない（一緒に扱う項目はまとめて）
      const keys = [...Object.keys(edit.set), ...edit.unset]
      const changedOutside = keys.filter((key) => !hasValue(target, key, edit.expect))
      const unchanged = keys.filter(
        (key) => !fieldGroup(key).some((member) => changedOutside.includes(member))
      )
      if (unchanged.length < keys.length) skip()
      return changeFields(edit.target, target, unchanged, () => {
        for (const key of unchanged) {
          if (Object.hasOwn(edit.set, key)) target[key] = edit.set[key]
          else delete target[key]
        }
        orderKeys(target, edit.order)
      })
    }
    case 'replace-item': {
      const key = edit.target === 'node' ? 'nodes' : 'edges'
      const items = list(key)
      const index = items?.findIndex((item) => isObject(item) && item.id === edit.item.id) ?? -1
      // 外で消されたか、変わった直後から外で変わっていたら戻さない
      if (items === undefined || index === -1 || !sameJson(items[index], edit.expect)) {
        skip()
        return []
      }
      const current = items[index] as JsonObject
      items[index] = structuredClone(edit.item)
      return [{ type: 'replace-item', target: edit.target, item: current, expect: edit.item }]
    }
    case 'restore-order': {
      const nodes = list('nodes')
      if (nodes === undefined) return []
      const before = nodeOrder()
      // 自分の操作の直後から、外で並べ替えられていたら戻さない（外で足されたもの・消されたものは比べない）
      const present = new Set(before)
      const expected = new Set(edit.expect)
      const now = before.filter((id) => expected.has(id))
      const then = edit.expect.filter((id) => present.has(id))
      if (!sameJson(now, then)) {
        skip()
        return []
      }
      const rank = new Map(edit.ids.map((id, index) => [id, index]))
      const rankOf = (node: unknown): number | undefined =>
        isObject(node) && typeof node.id === 'string' ? rank.get(node.id) : undefined
      // ids にあるノードがいる位置だけを使い、その中で並べ替える（外で足されたノードは動かさない）
      const slots = nodes.flatMap((node, index) => (rankOf(node) === undefined ? [] : [index]))
      const sorted = slots.map((slot) => nodes[slot]).sort((a, b) => rankOf(a)! - rankOf(b)!)
      slots.forEach((slot, index) => {
        nodes[slot] = sorted[index]
      })
      return [{ type: 'restore-order', ids: before, expect: nodeOrder() }]
    }
  }
}

/** item の keys を change で変え、それを元に戻す編集を返す。値の変わった項目（と一緒に扱う項目）だけを戻す
 * （変わらなければ戻すものはない）。戻すときに比べるため、変えた後の値も持たせる */
function changeFields(
  target: 'node' | 'line',
  item: JsonObject,
  keys: readonly string[],
  change: () => void
): RestoreFieldsEdit[] {
  const order = Object.keys(item)
  const before = fieldValues(item, keys)
  change()
  const changedKeys = keys.filter((key) => !hasValue(item, key, before))
  const changed = keys.filter((key) =>
    fieldGroup(key).some((member) => changedKeys.includes(member))
  )
  if (changed.length === 0) return []
  return [
    {
      type: 'restore-fields',
      target,
      id: String(item.id),
      // 前の値のうち、戻す項目だけ
      ...fieldValues({ ...before.set }, changed),
      order,
      expect: fieldValues(item, changed)
    }
  ]
}

/** item の keys の今の値。ない項目は unset に入れる */
function fieldValues(item: JsonObject, keys: readonly string[]): FieldValues {
  const set: JsonObject = {}
  const unset: string[] = []
  for (const key of keys) {
    if (Object.hasOwn(item, key)) set[key] = item[key]
    else unset.push(key)
  }
  return { set, unset }
}

/** item の key が values と同じ値か。values の set にない項目なら、item にもないか */
function hasValue(item: JsonObject, key: string, values: FieldValues): boolean {
  return Object.hasOwn(values.set, key)
    ? Object.hasOwn(item, key) && sameJson(item[key], values.set[key])
    : !Object.hasOwn(item, key)
}

/** item から keys の項目を除いた写し */
function omitKeys(item: JsonObject, keys: readonly string[]): JsonObject {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key)))
}

/** JSON の値として同じか。オブジェクトの項目の並びは比べない */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameJson(item, b[index]))
    )
  }
  if (!isObject(a) || !isObject(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
  )
}

/** item の項目を、order にある項目は order の順に、ほかの項目はその後ろに今の順で並べ直す */
function orderKeys(item: JsonObject, order: readonly string[]): void {
  const rank = new Map(order.map((key, index) => [key, index]))
  const keys = Object.keys(item).sort(
    (a, b) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length)
  )
  for (const key of keys) {
    const value = item[key]
    delete item[key]
    item[key] = value
  }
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
    if (isObject(item) && item.type === 'restore-node' && hasId(item.node) && isIndex(item.index)) {
      return { type: 'restore-node', node: item.node, index: item.index }
    }
    if (isObject(item) && item.type === 'restore-line' && hasId(item.line) && isIndex(item.index)) {
      return { type: 'restore-line', line: item.line, index: item.index }
    }
    // 前の形にそっくり戻すのは、同じ id のもの（変わった直後の形と前の形の id が同じ）だけ
    if (
      isObject(item) &&
      item.type === 'replace-item' &&
      (item.target === 'node' || item.target === 'line') &&
      hasId(item.item) &&
      hasId(item.expect) &&
      item.item.id === item.expect.id
    ) {
      return { type: 'replace-item', target: item.target, item: item.item, expect: item.expect }
    }
    if (
      isObject(item) &&
      item.type === 'restore-order' &&
      isStringList(item.ids) &&
      isStringList(item.expect)
    ) {
      return { type: 'restore-order', ids: item.ids, expect: item.expect }
    }
    if (isObject(item) && typeof item.id === 'string') {
      const { id } = item
      if ((item.type === 'set-geometry' || item.type === 'place-node') && hasGeometry(item)) {
        return { type: item.type, id, ...pickGeometry(item) }
      }
      if (item.type === 'add-card' && typeof item.text === 'string' && hasGeometry(item)) {
        return { type: 'add-card', id, text: item.text, ...pickGeometry(item) }
      }
      if (item.type === 'add-frame' && typeof item.label === 'string' && hasGeometry(item)) {
        const layout = readFrameLayout(item.layout)
        if (layout !== 'unreadable') {
          const frame = { type: 'add-frame', id, label: item.label, ...pickGeometry(item) } as const
          return layout === undefined ? frame : { ...frame, layout }
        }
      }
      if (item.type === 'set-frame-label' && typeof item.label === 'string') {
        return { type: 'set-frame-label', id, label: item.label }
      }
      if (item.type === 'set-frame-layout') {
        if (item.layout === null) return { type: 'set-frame-layout', id, layout: null }
        const layout = readFrameLayout(item.layout)
        if (layout !== undefined && layout !== 'unreadable') {
          return { type: 'set-frame-layout', id, layout }
        }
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
      if (item.type === 'remove-node' || item.type === 'remove-line') {
        if (item.expect === undefined) return { type: item.type, id }
        // 取り消しで足したものを消すときの、足した直後の形
        if (hasId(item.expect) && item.expect.id === id) {
          if (item.ignore === undefined) return { type: item.type, id, expect: item.expect }
          // 比べない項目は、ノードの位置・大きさと "frame" だけ
          if (
            item.type === 'remove-node' &&
            isStringList(item.ignore) &&
            item.ignore.every((key) => PLACED_KEYS.includes(key))
          ) {
            return { type: 'remove-node', id, expect: item.expect, ignore: item.ignore }
          }
        }
      }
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
      // 前の値に戻すのは、取り消しで戻せる項目だけ
      if (
        item.type === 'restore-fields' &&
        (item.target === 'node' || item.target === 'line') &&
        isRestorableValues(item) &&
        isRestorableValues(item.expect) &&
        isStringList(item.order)
      ) {
        const { target, set, unset, order, expect } = item
        return { type: 'restore-fields', target, id, set, unset, order, expect }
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

/** 並べ方を、ファイルに書く形（flow・columns・gap・padding・stretch の順の新しいオブジェクト）にする。
 * 自由な置き方は flow だけ。columns は格子と列ごとに積むのときだけ、stretch は true のときだけ書く */
function layoutJson(layout: FrameLayout): JsonObject {
  if (layout.flow === 'free') return { flow: layout.flow }
  const { flow, gap, padding, stretch } = layout
  return {
    flow,
    ...(hasColumns(flow) ? { columns: layoutColumns(layout) } : {}),
    gap: Math.round(gap),
    padding: Math.round(padding),
    ...(stretch === true ? { stretch } : {})
  }
}

/** 値があれば項目に書き、なければ項目を消す */
function setOrDelete(target: JsonObject, key: string, value: string | undefined): void {
  if (value === undefined) delete target[key]
  else target[key] = value
}

/** 取り消しで戻せる項目だけの値（FieldValues）か */
function isRestorableValues(value: unknown): value is FieldValues {
  return (
    isObject(value) &&
    isObject(value.set) &&
    Object.keys(value.set).every((key) => RESTORABLE_KEYS.includes(key)) &&
    isStringList(value.unset) &&
    value.unset.every((key) => RESTORABLE_KEYS.includes(key))
  )
}

function hasId(value: unknown): value is JsonObject {
  return isObject(value) && typeof value.id === 'string'
}

function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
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

/** 元のファイルに合わせて書く（字下げの文字、最後の改行の有無）。
 * 字下げは、最初の字下げのある行のもの（タブか、何文字かの空白）をそのまま使う。字下げのある行がなければ 1 行に詰める。
 * ただし、編集の前が空の盤面（wasEmpty）で、何かを足したときは、アプリが作る盤面と同じ字下げで書く
 * （`{}` のような空の盤面は、詰めた書き方を選んだ手がかりにならないため） */
function stringifyLike(source: string, json: JsonObject, wasEmpty: boolean): string {
  const found = /^([ \t]+)\S/m.exec(source)?.[1]
  const indent = found ?? (wasEmpty && !isEmptyBoard(json) ? NEW_BOARD_INDENT : '')
  return JSON.stringify(json, null, indent) + (source.endsWith('\n') ? '\n' : '')
}

/** nodes も edges もない（項目がないか、空の並び）盤面か */
function isEmptyBoard(json: JsonObject): boolean {
  return [json.nodes, json.edges].every((items) => !Array.isArray(items) || items.length === 0)
}

function isFiniteNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** ファイルの nodes の 1 つが枠（group）か */
function isGroupNode(node: unknown): boolean {
  return isObject(node) && node.type === 'group'
}
