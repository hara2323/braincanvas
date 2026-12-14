// 盤面の一部のコピーと貼り付け。コピーしたものは JSON Canvas の形（nodes と edges）の文字にしてクリップボードに書く。
// こうすると、別の盤面にも、Claude Code などほかのアプリにも貼れる

import { createId, type BoardEdit } from './board-edit'
import { parseBoard } from './board-file'
import type { Board, BoardNode, Line } from './board-model'

/** 盤面から、ids のノードと、両端とも ids に入っている線を抜き出す。並びは盤面のまま */
export function pickCopy(board: Board, ids: ReadonlySet<string>): Board {
  return {
    nodes: board.nodes.filter((node) => ids.has(node.id)),
    edges: board.edges.filter((line) => ids.has(line.fromNode) && ids.has(line.toNode))
  }
}

/** コピーしたものを、クリップボードに書く文字にする */
export function toCopyText(copy: Board): string {
  return JSON.stringify(copy, null, 2)
}

/** クリップボードの文字を、貼れるものにする。JSON Canvas の形でないか、カードも枠もなければ null。
 * id が重なっているノード（id のないものが 2 つ以上も）があれば、JSON Canvas の形でなく、
 * 線の両端がどれを指すかも決まらないので null */
export function readCopy(text: string): Board | null {
  try {
    const board = parseBoard(text)
    if (board.nodes.length === 0) return null
    const ids = new Set(board.nodes.map((node) => node.id))
    return ids.size === board.nodes.length ? board : null
  } catch {
    return null
  }
}

/** 貼るものを作る。ノードと線に、usedIds と重ならない新しい id を付け、全体の真ん中が center に来るように動かす。
 * 線の辺は書かない（アプリが書く線は辺を持たず、表示するときに向き合う辺を選ぶ） */
export function placeCopy(
  copy: Board,
  center: { x: number; y: number },
  usedIds: ReadonlySet<string>
): Board {
  const used = new Set(usedIds)
  const newId = (): string => {
    const id = createId(used)
    used.add(id)
    return id
  }
  const nodeIds = new Map(copy.nodes.map((node) => [node.id, newId()]))
  const left = Math.min(...copy.nodes.map((node) => node.x))
  const top = Math.min(...copy.nodes.map((node) => node.y))
  const right = Math.max(...copy.nodes.map((node) => node.x + node.width))
  const bottom = Math.max(...copy.nodes.map((node) => node.y + node.height))
  const dx = Math.round(center.x - (left + right) / 2)
  const dy = Math.round(center.y - (top + bottom) / 2)
  return {
    nodes: copy.nodes.map((node): BoardNode => ({
      ...node,
      id: nodeIds.get(node.id)!,
      x: node.x + dx,
      y: node.y + dy
    })),
    edges: copy.edges.map((line): Line => ({
      id: newId(),
      fromNode: nodeIds.get(line.fromNode)!,
      fromEnd: line.fromEnd,
      toNode: nodeIds.get(line.toNode)!,
      toEnd: line.toEnd,
      ...(line.color === undefined ? {} : { color: line.color }),
      ...(line.label === undefined ? {} : { label: line.label })
    }))
  }
}

/** 貼ったものを盤面ファイルに書く編集。カードは並びの末尾に、枠は最後の枠のすぐ後に、貼るものの順のまま入る。
 * 枠の並べ方（layout）も写す */
export function pasteEdits(placed: Board): BoardEdit[] {
  const nodeEdits = placed.nodes.flatMap((node): BoardEdit[] => {
    const { id, x, y, width, height } = node
    const add: BoardEdit =
      node.type === 'text'
        ? { type: 'add-card', id, text: node.text, x, y, width, height }
        : {
            type: 'add-frame',
            id,
            label: node.label ?? '',
            x,
            y,
            width,
            height,
            ...(node.layout === undefined ? {} : { layout: node.layout })
          }
    return node.color === undefined
      ? [add]
      : [add, { type: 'set-node-color', id, color: node.color }]
  })
  const lineEdits = placed.edges.flatMap((line): BoardEdit[] => {
    const { id } = line
    const edits: BoardEdit[] = [
      { type: 'add-line', id, fromNode: line.fromNode, toNode: line.toNode }
    ]
    // 端の形は、既定（始まりはなし、終わりは矢印）と違うときだけ書く
    if (line.fromEnd !== 'none' || line.toEnd !== 'arrow') {
      edits.push({ type: 'set-line-ends', id, fromEnd: line.fromEnd, toEnd: line.toEnd })
    }
    if (line.label !== undefined) edits.push({ type: 'set-line-label', id, label: line.label })
    if (line.color !== undefined) edits.push({ type: 'set-line-color', id, color: line.color })
    return edits
  })
  return [...nodeEdits, ...lineEdits]
}
