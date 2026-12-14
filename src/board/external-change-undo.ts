// 外から（Claude などが）盤面ファイルを書き換えたとき、それを元に戻す編集を作る（アプリの ⌘Z で戻すため）。
// 戻す編集は、自分の操作の取り消しと同じ形にする。その後に同じ所が変わっていたら、そこは戻さない
import {
  GEOMETRY_KEYS,
  PLACED_KEYS,
  RESTORABLE_KEYS,
  fieldGroup,
  sameJson,
  type BoardEdit,
  type JsonObject
} from './board-edit'

/** ファイルの中のノードか線と、その並びの位置 */
interface Located {
  item: JsonObject
  index: number
}

/**
 * 盤面ファイルの中身が before から after に変わったとき、after を before に戻す編集を返す。
 * after が盤面として読めなければ（JSON の誤りなど）null を返す。before が読めなければ戻すものはない（空の並び）。
 * 戻す順：足された線 → 足されたノード → 重なりの順 → 消されたノード → 消された線 → 変わったノードと線。
 * 足されたノードのうち、位置か大きさが書いていないか "frame" のあるもの（アプリがこれから置くもの）は、
 * 置いた後でも消せるよう、位置・大きさと "frame" を比べない
 */
export function externalChangeUndo(before: string, after: string): BoardEdit[] | null {
  const next = readBoardJson(after)
  if (next === null) return null
  const prev = readBoardJson(before)
  if (prev === null) return []

  const prevNodes = byId(prev.nodes)
  const nextNodes = byId(next.nodes)
  const prevLines = byId(prev.edges)
  const nextLines = byId(next.edges)

  const added = (from: Map<string, Located>, to: Map<string, Located>): Located[] =>
    [...to.entries()].filter(([id]) => !from.has(id)).map(([, located]) => located)
  // 消されたものは、元の並びの位置の順に戻す（前から入れると、どれも元の位置に入る）
  const removed = (from: Map<string, Located>, to: Map<string, Located>): Located[] =>
    added(to, from).sort((a, b) => a.index - b.index)

  const edits: BoardEdit[] = []
  // 足された線を先に消す（足されたノードにつながっていると、ノードを消せないため）
  for (const { item } of added(prevLines, nextLines)) {
    edits.push({ type: 'remove-line', id: String(item.id), expect: item })
  }
  for (const { item } of added(prevNodes, nextNodes)) {
    edits.push({
      type: 'remove-node',
      id: String(item.id),
      expect: item,
      ...(awaitsPlacement(item) ? { ignore: [...PLACED_KEYS] } : {})
    })
  }
  // 両方にあるノードの重なりの順が変わっていたら戻す（消されたノードを戻す前に、残ったものを並べ直す）
  const prevOrder = [...prevNodes.keys()]
  const nextOrder = [...nextNodes.keys()]
  const common = (order: string[], other: Map<string, Located>): string[] =>
    order.filter((id) => other.has(id))
  if (!sameJson(common(prevOrder, nextNodes), common(nextOrder, prevNodes))) {
    edits.push({ type: 'restore-order', ids: prevOrder, expect: nextOrder })
  }
  for (const { item, index } of removed(prevNodes, nextNodes)) {
    edits.push({ type: 'restore-node', node: item, index })
  }
  for (const { item, index } of removed(prevLines, nextLines)) {
    edits.push({ type: 'restore-line', line: item, index })
  }
  for (const [target, from, to] of [
    ['node', prevNodes, nextNodes],
    ['line', prevLines, nextLines]
  ] as const) {
    for (const [id, { item: then }] of from) {
      const now = to.get(id)?.item
      if (now !== undefined) edits.push(...restoreChanged(target, then, now))
    }
  }
  return edits
}

/** 両方にあるノードか線が then から now に変わっていたら、then に戻す編集。
 * 変わった項目がどれも取り消しで戻せる項目なら、その項目だけを戻す（一緒に扱う項目はまとめて）。
 * ほかの項目（線の両端、知らない項目など）も変わっていたら、そっくり戻す */
function restoreChanged(target: 'node' | 'line', then: JsonObject, now: JsonObject): BoardEdit[] {
  const keys = [...new Set([...Object.keys(then), ...Object.keys(now)])]
  const changed = keys.filter((key) => !sameField(then, now, key))
  if (changed.length === 0) return []
  if (!changed.every((key) => RESTORABLE_KEYS.includes(key))) {
    return [{ type: 'replace-item', target, item: then, expect: now }]
  }
  const restored = RESTORABLE_KEYS.filter((key) =>
    fieldGroup(key).some((member) => changed.includes(member))
  )
  return [
    {
      type: 'restore-fields',
      target,
      id: String(then.id),
      ...fieldValues(then, restored),
      order: Object.keys(then),
      expect: fieldValues(now, restored)
    }
  ]
}

/** アプリがこれから置くノードか（位置か大きさが数で書いていないか、"frame" で枠を指している） */
function awaitsPlacement(node: JsonObject): boolean {
  return (
    Object.hasOwn(node, 'frame') ||
    GEOMETRY_KEYS.some((key) => typeof node[key] !== 'number' || !Number.isFinite(node[key]))
  )
}

/** a と b の key が同じか（どちらにもないものも同じ） */
function sameField(a: JsonObject, b: JsonObject, key: string): boolean {
  const inA = Object.hasOwn(a, key)
  return inA === Object.hasOwn(b, key) && (!inA || sameJson(a[key], b[key]))
}

/** item の keys の値。ない項目は unset に入れる */
function fieldValues(
  item: JsonObject,
  keys: readonly string[]
): { set: JsonObject; unset: string[] } {
  const set: JsonObject = {}
  const unset: string[] = []
  for (const key of keys) {
    if (Object.hasOwn(item, key)) set[key] = item[key]
    else unset.push(key)
  }
  return { set, unset }
}

/** id を持つ項目を id ごとに引けるようにする（並びの順のまま。同じ id が 2 つあれば前のもの） */
function byId(items: unknown[]): Map<string, Located> {
  const map = new Map<string, Located>()
  items.forEach((item, index) => {
    if (isObject(item) && typeof item.id === 'string' && !map.has(item.id)) {
      map.set(item.id, { item, index })
    }
  })
  return map
}

/** 盤面ファイルの中身として読めるか（JSON のオブジェクトか） */
export function readsAsBoard(text: string): boolean {
  return readBoardJson(text) !== null
}

/** 盤面ファイルの中身の nodes と edges。JSON のオブジェクトとして読めなければ null */
function readBoardJson(text: string): { nodes: unknown[]; edges: unknown[] } | null {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(json)) return null
  return {
    nodes: Array.isArray(json.nodes) ? json.nodes : [],
    edges: Array.isArray(json.edges) ? json.edges : []
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
