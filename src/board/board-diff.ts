// 2 つの盤面の違い。外から書き換えられたときに、画面で光らせるものを決めるのに使う
import type { Board, BoardNode, Line } from './board-model'

/** after のノードと線のうち、before から足されたか変わったものの id。
 * 消えたものと、重なりの順だけが変わったものは含めない。
 * 位置と大きさは整数に丸めて比べる（画面の座標はドラッグの後に端数を持つが、ファイルには丸めて書くため） */
export function changedIds(before: Board, after: Board): Set<string> {
  const nodesBefore = new Map(before.nodes.map((node) => [node.id, nodeFields(node)]))
  const linesBefore = new Map(before.edges.map((line) => [line.id, lineFields(line)]))
  const changed = new Set<string>()
  for (const node of after.nodes) {
    if (!sameFields(nodesBefore.get(node.id), nodeFields(node))) changed.add(node.id)
  }
  for (const line of after.edges) {
    if (!sameFields(linesBefore.get(line.id), lineFields(line))) changed.add(line.id)
  }
  return changed
}

/** 比べるノードの項目（種類、位置と大きさ、色、カードの文字か枠の名前） */
function nodeFields(node: BoardNode): unknown[] {
  const geometry = [node.x, node.y, node.width, node.height].map(Math.round)
  const content = node.type === 'text' ? node.text : node.label
  return [node.type, ...geometry, node.color, content]
}

/** 比べる線の項目（つなぎ先と辺、端の形、色、ラベル） */
function lineFields(line: Line): unknown[] {
  return [
    line.fromNode,
    line.fromSide,
    line.fromEnd,
    line.toNode,
    line.toSide,
    line.toEnd,
    line.color,
    line.label
  ]
}

/** 項目がすべて同じか。before がない（足された）なら false */
function sameFields(before: unknown[] | undefined, after: unknown[]): boolean {
  return before !== undefined && before.every((value, index) => value === after[index])
}
