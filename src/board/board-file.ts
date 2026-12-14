// 盤面ファイル（JSON Canvas 1.0）の読み込み。今は表示に要るものだけを読み、細かい確かめは後で足す

import {
  isCanvasColor,
  readFrameLayout,
  type Board,
  type BoardNode,
  type CanvasColor,
  type Line,
  type LineEnd,
  type LineSide,
  type MissingGeometry
} from './board-model'

type JsonObject = Record<string, unknown>

const SIDES: readonly string[] = ['top', 'right', 'bottom', 'left']

/** 盤面ファイルの文字列を盤面にする。JSON として読めなければ例外を投げる */
export function parseBoard(source: string): Board {
  const json: unknown = JSON.parse(source)
  const rawNodes = isObject(json) && Array.isArray(json.nodes) ? json.nodes : []
  const rawEdges = isObject(json) && Array.isArray(json.edges) ? json.edges : []
  const nodes = rawNodes.flatMap(toNode)
  // 読んだノード同士をつなぐ線だけを残す（まだ扱わない種類のノードにつながる線は出さない）
  const nodeIds = new Set(nodes.map((node) => node.id))
  const edges = rawEdges
    .flatMap(toLine)
    .filter((line) => nodeIds.has(line.fromNode) && nodeIds.has(line.toNode))
  return { nodes, edges }
}

/** 盤面ファイルのノードのうち、parseBoard が読まない種類（file・link など）の数。JSON として読めなければ例外を投げる */
export function countUnreadNodes(source: string): number {
  const json: unknown = JSON.parse(source)
  const rawNodes = isObject(json) && Array.isArray(json.nodes) ? json.nodes : []
  return rawNodes.filter((node) => toNode(node).length === 0).length
}

/** 盤面ファイルの枠のうち、`"layout"`（並べ方）が読めないものの id（ファイルの並びの順）。
 * JSON として読めなければ例外を投げる */
export function findUnreadLayouts(source: string): string[] {
  const json: unknown = JSON.parse(source)
  const rawNodes = isObject(json) && Array.isArray(json.nodes) ? json.nodes : []
  return rawNodes.flatMap((node) =>
    isObject(node) && node.type === 'group' && readFrameLayout(node.layout) === 'unreadable'
      ? [String(node.id)]
      : []
  )
}

/** 今扱うのはカード（text）と枠（group）だけ。それ以外の種類はまだ読まない。
 * 位置か大きさが書いていなければ、仮の値を入れて missing に印を付ける（アプリが決めて書き戻す）。
 * `"frame"`（入れる枠の id）は文字なら空でも読む（アプリが置いて消す。合わない id も消すため）。
 * 枠の `"layout"`（並べ方）は、読めなければ持たない（ファイルには残る） */
function toNode(value: unknown): BoardNode[] {
  if (!isObject(value)) return []
  const missing: MissingGeometry = {
    position: !isNumber(value.x) || !isNumber(value.y),
    size: !isNumber(value.width) || !isNumber(value.height)
  }
  const base = {
    id: String(value.id),
    x: toNumber(value.x, 0),
    y: toNumber(value.y, 0),
    width: toNumber(value.width, 250),
    height: toNumber(value.height, 120),
    ...optional('color', toColor(value.color)),
    ...optional('missing', missing.position || missing.size ? missing : undefined),
    ...optional('frame', typeof value.frame === 'string' ? value.frame : undefined)
  }
  if (value.type === 'text') {
    return [{ ...base, type: 'text', text: typeof value.text === 'string' ? value.text : '' }]
  }
  if (value.type === 'group') {
    const layout = readFrameLayout(value.layout)
    return [
      {
        ...base,
        type: 'group',
        ...optional('label', toText(value.label)),
        ...optional('layout', layout === 'unreadable' ? undefined : layout),
        ...(layout === 'unreadable' ? { unreadableLayout: true as const } : {})
      }
    ]
  }
  return []
}

function toLine(value: unknown): Line[] {
  if (!isObject(value)) return []
  return [
    {
      id: String(value.id),
      fromNode: String(value.fromNode),
      ...optional('fromSide', toSide(value.fromSide)),
      fromEnd: toEnd(value.fromEnd, 'none'),
      toNode: String(value.toNode),
      ...optional('toSide', toSide(value.toSide)),
      toEnd: toEnd(value.toEnd, 'arrow'),
      ...optional('color', toColor(value.color)),
      ...optional('label', toText(value.label))
    }
  ]
}

/** 値があるときだけ項目を足す（ないときは項目ごと省く） */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function toNumber(value: unknown, fallback: number): number {
  return isNumber(value) ? Math.round(value) : fallback
}

function toText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function toSide(value: unknown): LineSide | undefined {
  return typeof value === 'string' && SIDES.includes(value) ? (value as LineSide) : undefined
}

function toEnd(value: unknown, fallback: LineEnd): LineEnd {
  return value === 'none' || value === 'arrow' ? value : fallback
}

/** プリセット（"1"〜"6"）か "#RRGGBB" の色だけを受け取る */
function toColor(value: unknown): CanvasColor | undefined {
  return isCanvasColor(value) ? value : undefined
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
