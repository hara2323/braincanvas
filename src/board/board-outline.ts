// 盤面の中身をテキストにする（`braincanvas outline`）。Claude が座標を計算せずに、枠の入れ子と中身・線を読むため。
// 位置は出さない（入れ子と並びの順で表す）。カードは id と 1 行目、枠は名前と id と並びの向き
// （並べ方の値のある枠は、値の向き・間隔・余白）を出す。列ごとに積む枠の中身は、列ごとに見出しを付けて出す

import {
  hasColumns,
  layoutColumns,
  type Board,
  type BoardNode,
  type CanvasColor,
  type FrameLayout,
  type Line
} from './board-model'
import {
  buildTree,
  findFrame,
  findLayoutProblems,
  isTreeFrame,
  stackColumnsOf,
  type Flow,
  type LayoutProblem,
  type TreeNode
} from './board-tree'

export interface OutlineOptions {
  /** この枠（名前か id）とその中だけを出す */
  frame?: string
  /** このノードを含む、盤面の一番上の枠とカードだけを出す（edit で触った所を見せるため）。frame と一緒には使わない */
  focus?: ReadonlySet<string>
  /** 置き方の崩れを出すか（既定は出す） */
  checks?: boolean
  /** カードの文を全部出す（なければ 1 行目だけ） */
  text?: boolean
  /** アプリが扱わない種類のノード（file・link など）の数。1 つ以上なら、数を出す */
  ignored?: number
  /** 並べ方（`"layout"`）が読めない枠の id。出す枠の中にあれば、最後に出す */
  unreadLayouts?: readonly string[]
}

export type OutlineResult = { ok: true; text: string } | { ok: false; error: string }

// 1 行目を出すときの長さの上限（文字）。線の両端に出すときは、さらに短くする
const FIRST_LINE_MAX = 80
const LINE_END_MAX = 40
const INDENT = '  '

const FLOW_NAMES: Record<Flow, string> = {
  column: '縦 1 列',
  row: '横 1 行',
  grid: '格子',
  stacks: '列ごとに積む',
  free: '自由な置き方',
  empty: '空'
}

const PRESET_COLOR_NAMES: Record<string, string> = {
  '1': '赤',
  '2': '橙',
  '3': '黄',
  '4': '緑',
  '5': '水色',
  '6': '紫'
}

/** 盤面の中身をテキストにする。frame を渡せば、その枠とその中だけを出す */
export function formatOutline(board: Board, options: OutlineOptions = {}): OutlineResult {
  const tree = buildTree(board)
  const byId = new Map(board.nodes.map((node) => [node.id, node]))

  let roots: TreeNode[] = tree.items
  let header: string
  const focus = options.focus
  if (focus !== undefined) {
    roots = tree.items.filter((item) => [...subtreeIds([item])].some((id) => focus.has(id)))
    header = `触った所（盤面の一番上の枠ごと）：${counts(board.nodes.filter((node) => subtreeIds(roots).has(node.id)))}`
  } else if (options.frame !== undefined) {
    const found = findFrame(board, options.frame)
    if (!found.ok) return found
    if (found.frame.missing?.position === true) {
      return {
        ok: false,
        error: `枠「${options.frame}」はまだ置かれていません（アプリで開くと置かれます）`
      }
    }
    const target = findInTree(tree.items, found.frame.id)
    if (target === undefined) return { ok: false, error: `枠「${options.frame}」が見つかりません` }
    roots = [target]
    const inner = subtreeIds(roots)
    header = `${frameName(found.frame)}とその中：${counts(board.nodes.filter((node) => inner.has(node.id)))}`
  } else {
    // 盤面の一番上の並びの向きは出さない（edit はいつも自由な置き方として扱うため）
    header = `${counts(board.nodes)}・線 ${board.edges.length}`
  }

  const shown = subtreeIds(roots)
  // 一部だけを出すときは、出す枠の中に入れるつもりの、まだ置かれていないノードも出す
  const partial = options.frame !== undefined || focus !== undefined
  const unplaced = !partial
    ? tree.unplaced
    : tree.unplaced.filter((node) => node.frame !== undefined && shown.has(node.frame))
  const unplacedIds = new Set(unplaced.map((node) => node.id))
  const visible = (id: string): boolean => shown.has(id) || unplacedIds.has(id)
  const lines = !partial
    ? board.edges
    : board.edges.filter((line) => visible(line.fromNode) || visible(line.toNode))
  const problems =
    options.checks === false
      ? []
      : findLayoutProblems(board).filter((problem) =>
          problemIds(problem).some((id) => shown.has(id))
        )

  const out: string[] = [header]
  for (const item of roots) writeTreeNode(out, item, 0, options.text === true)
  if (lines.length > 0) {
    out.push('線')
    const endNames = lineEndNames(board.nodes)
    for (const line of lines) out.push(INDENT + describeLine(line, endNames))
  }
  if (unplaced.length > 0) {
    out.push('まだ置かれていないノード（アプリで開くと置かれる）')
    for (const node of unplaced) {
      const target = node.frame === undefined ? undefined : byId.get(node.frame)
      const into =
        target === undefined
          ? ''
          : `  入れる枠：${target.type === 'group' ? frameName(target) : target.id}`
      out.push(INDENT + describeNodeLine(node) + into)
    }
  }
  if (!partial && (options.ignored ?? 0) > 0) {
    out.push(`アプリが扱わない種類のノード（file・link など）：${options.ignored}`)
  }
  const unreadLayouts = (options.unreadLayouts ?? []).filter((id) => shown.has(id))
  if (unreadLayouts.length > 0) {
    const names = unreadLayouts.map((id) => {
      const node = byId.get(id)
      return node?.type === 'group' ? `${frameName(node)} ${id}` : id
    })
    out.push(
      `並べ方（layout）が読めない枠（値のない枠として扱う）${unreadLayouts.length}：${names.join('、')}`
    )
  }
  if (problems.length > 0) {
    out.push(`点検：${problemCounts(problems)}`)
    for (const problem of problems) out.push(INDENT + describeProblem(problem))
  }
  return { ok: true, text: out.join('\n') + '\n' }
}

/** 入れ子の中から、id の枠を探す */
function findInTree(items: readonly TreeNode[], id: string): TreeNode | undefined {
  for (const item of items) {
    if (item.node.id === id) return item
    if (isTreeFrame(item)) {
      const found = findInTree(item.children, id)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** 入れ子に入っているノードの id（枠の中身も含む） */
function subtreeIds(items: readonly TreeNode[]): Set<string> {
  const ids = new Set<string>()
  const visit = (item: TreeNode): void => {
    ids.add(item.node.id)
    if (isTreeFrame(item)) item.children.forEach(visit)
  }
  items.forEach(visit)
  return ids
}

function counts(nodes: readonly BoardNode[]): string {
  const cards = nodes.filter((node) => node.type === 'text').length
  return `カード ${cards}・枠 ${nodes.length - cards}`
}

function writeTreeNode(out: string[], item: TreeNode, depth: number, fullText: boolean): void {
  const indent = INDENT.repeat(depth)
  if (isTreeFrame(item)) {
    const color = colorNote(item.node.color)
    const { layout } = item.node
    const arrangement =
      layout === undefined
        ? FLOW_NAMES[item.flow]
        : `${describeLayout(layout)}${item.children.length === 0 ? '・空' : ''}`
    out.push(
      `${indent}${frameName(item.node)} ${item.node.id}  ${arrangement}${color === '' ? '' : `・${color}`}`
    )
    if (layout?.flow === 'stacks') {
      stackColumnsInTree(item.children, layout.columns ?? 1).forEach((column, index) => {
        const count = column.length === 0 ? '空' : String(column.length)
        out.push(`${indent}${INDENT}${index + 1} 列目（${count}）`)
        for (const child of column) writeTreeNode(out, child, depth + 2, fullText)
      })
      return
    }
    for (const child of item.children) writeTreeNode(out, child, depth + 1, fullText)
    return
  }
  const card = item.node
  if (!fullText) {
    out.push(indent + describeNodeLine(card))
    return
  }
  const color = colorNote(card.color)
  out.push(`${indent}${card.id}${color === '' ? '' : `  （${color}）`}`)
  const textLines = card.text === '' ? ['（空）'] : card.text.split('\n')
  for (const line of textLines) out.push(line === '' ? '' : indent + INDENT + line)
}

/** 列ごとに積む枠の中身を列に分ける（盤面の並べ直しと同じ分け方。足りない列は空の列として右に足す） */
function stackColumnsInTree(children: readonly TreeNode[], columns: number): TreeNode[][] {
  const byNode = new Map(children.map((child) => [child.node, child]))
  const lists = stackColumnsOf(
    children.map((child) => child.node),
    columns
  ).map((column) => column.map((node) => byNode.get(node)!))
  while (lists.length < columns) lists.push([])
  return lists
}

/** ノード 1 つを 1 行で：カードは id と 1 行目（ほかの行の数と色）、枠は名前と id */
function describeNodeLine(node: BoardNode): string {
  if (node.type === 'group') {
    const color = colorNote(node.color)
    return `${frameName(node)} ${node.id}${color === '' ? '' : `  （${color}）`}`
  }
  const notes = [moreLinesNote(node.text), colorNote(node.color)].filter((note) => note !== '')
  return `${node.id}  ${firstLine(node.text, FIRST_LINE_MAX)}${notes.length === 0 ? '' : `  （${notes.join('・')}）`}`
}

/** 並べ方の値を短く：向き（格子と列ごとに積むは列の数も）・間隔・余白（そろえる値があれば添える）。
 * 自由な置き方の値は、値のない枠と見分けられるようにする */
export function describeLayout(layout: FrameLayout): string {
  if (layout.flow === 'free') return `${FLOW_NAMES.free}（値）`
  const stretched = { column: '幅', row: '高さ', grid: '幅と高さ', stacks: '幅' }[layout.flow]
  const stretch = layout.stretch === true ? `・中の枠の${stretched}をそろえる` : ''
  const flow = hasColumns(layout.flow)
    ? `${FLOW_NAMES[layout.flow]} ${layoutColumns(layout)} 列`
    : FLOW_NAMES[layout.flow]
  return `${flow}・間隔 ${layout.gap}・余白 ${layout.padding}${stretch}`
}

export function frameName(frame: { label?: string }): string {
  return frame.label === undefined ? '枠（名前なし）' : `枠「${frame.label}」`
}

/** カードの 1 行目（空の行は飛ばす）。長ければ切って … を付ける */
export function firstLine(text: string, max = FIRST_LINE_MAX): string {
  const line = text.split('\n').find((row) => row.trim() !== '')
  if (line === undefined) return '（空）'
  const trimmed = line.trim()
  const chars = [...trimmed]
  return chars.length <= max ? trimmed : chars.slice(0, max).join('') + '…'
}

/** 1 行目のほかに中身のある行の数 */
function moreLinesNote(text: string): string {
  const rows = text.split('\n').filter((row) => row.trim() !== '')
  return rows.length > 1 ? `ほか ${rows.length - 1} 行` : ''
}

function colorNote(color: CanvasColor | undefined): string {
  if (color === undefined) return ''
  return `色 ${PRESET_COLOR_NAMES[color] ?? color}`
}

/** 線の端に出す名前（カードは 1 行目、枠は名前）。同じ名前のノードがほかにもあれば、id を添える */
function lineEndNames(nodes: readonly BoardNode[]): Map<string, string> {
  const nameOf = (node: BoardNode): string =>
    node.type === 'group' ? frameName(node) : firstLine(node.text, LINE_END_MAX)
  const uses = new Map<string, number>()
  for (const node of nodes) uses.set(nameOf(node), (uses.get(nameOf(node)) ?? 0) + 1)
  return new Map(
    nodes.map((node) => {
      const name = nameOf(node)
      return [node.id, (uses.get(name) ?? 0) > 1 ? `${name}（${node.id}）` : name]
    })
  )
}

/** 線を 1 行で：id、両端、向き、ラベル、色 */
function describeLine(line: Line, endNames: ReadonlyMap<string, string>): string {
  const end = (id: string): string => endNames.get(id) ?? id
  const arrow =
    line.fromEnd === 'arrow'
      ? line.toEnd === 'arrow'
        ? '↔'
        : '←'
      : line.toEnd === 'arrow'
        ? '→'
        : '—'
  const label = line.label === undefined ? '' : `  「${line.label}」`
  const color = colorNote(line.color)
  return `${line.id}  ${end(line.fromNode)} ${arrow} ${end(line.toNode)}${label}${color === '' ? '' : `  （${color}）`}`
}

/** 置き方の崩れを見分ける鍵（前後の盤面で同じ崩れかを比べるため） */
export function problemKey(problem: LayoutProblem): string {
  return problem.kind === 'overlap'
    ? `overlap:${[problem.a.id, problem.b.id].sort().join(':')}`
    : `straddle:${problem.node.id}:${problem.frame.id}`
}

function problemIds(problem: LayoutProblem): string[] {
  return problem.kind === 'overlap'
    ? [problem.a.id, problem.b.id]
    : [problem.node.id, problem.frame.id]
}

export function problemCounts(problems: readonly LayoutProblem[]): string {
  const overlaps = problems.filter((problem) => problem.kind === 'overlap').length
  return `カードの重なり ${overlaps}・枠からのはみ出し ${problems.length - overlaps}`
}

export function describeProblem(problem: LayoutProblem): string {
  const name = (node: BoardNode): string =>
    node.type === 'group'
      ? `${frameName(node)}（${node.id}）`
      : `${node.id}（${firstLine(node.text, LINE_END_MAX)}）`
  return problem.kind === 'overlap'
    ? `重なり：${name(problem.a)} と ${name(problem.b)}`
    : `はみ出し：${name(problem.node)} が ${name(problem.frame)} にかかっている`
}
