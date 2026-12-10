// 枠の中の並べ方（`braincanvas edit` が使う）。入れる・抜く・大きさが変わる、のたびに位置を決め直す。
// - 枠の中の並びの向き（縦 1 列・横 1 行・自由な置き方）は、始めの位置から決めて守る。空の枠と新しい枠は縦 1 列
// - 触った所より後ろのものだけを、増えた・減った分だけずらす。前のもの・並びの間隔は変えない
// - 枠の大きさは、中身に合わせて伸び縮みさせる（中身の外の余白は始めのまま）。伸び縮みは外側の枠へ順に伝える
// - 自由な置き方の枠と盤面の一番上では、今あるものを動かさない。足すものは今あるものの下に縦に足し、
//   伸びたものの下にあって横の範囲が重なるものは、伸びた分だけ下へずらす（縮んでも上へは寄せない）

import { PLACEMENT_GAP } from './card-placement'
import type { Geometry } from './board-edit'
import type { Board, BoardNode, Frame } from './board-model'
import { buildTree, isTreeFrame, type Flow, type TreeNode } from './board-tree'

/** 並べるものの間と、枠の縁との間（盤面の座標）。足すときの間隔の上限でもある */
export const FLOW_GAP = PLACEMENT_GAP
/** 足すときの間隔の下限。今の並びの間隔がこれより狭くても、これだけあける */
const MIN_GAP = 20
/** 名前のある枠を縦に積むときの間隔の下限（名前は枠の上の外に出るため） */
const LABELED_FRAME_GAP = 40
/** 中身のない新しい枠の高さと、新しい枠の幅の下限（カードの幅 260 と両側の余白） */
export const EMPTY_FRAME_HEIGHT = 120
export const MIN_FRAME_WIDTH = 260 + 2 * FLOW_GAP

/** 入れ物：枠の id か、盤面の一番上（undefined） */
export type ContainerId = string | undefined

/** 中身の外の余白。始めに中身がなかった枠は、大きさを中身に合わせて伸ばすだけにする（縮めない） */
interface Pads {
  right: number
  bottom: number
  wasEmpty: boolean
}

export class FlowLayout {
  private readonly nodes = new Map<string, BoardNode>()
  private readonly parents = new Map<string, ContainerId>()
  private readonly childLists = new Map<ContainerId, string[]>()
  private readonly flows = new Map<ContainerId, Flow>()
  private readonly pads = new Map<string, Pads>()

  /** 位置の書いてあるノードで入れ子を組み立てる（位置のないノードは扱わない）。ノードは写しを持つ */
  constructor(board: Board) {
    const tree = buildTree(board)
    const visit = (items: readonly TreeNode[], flow: Flow, container: ContainerId): void => {
      this.flows.set(container, flow === 'empty' ? 'column' : flow)
      this.childLists.set(
        container,
        items.map((item) => item.node.id)
      )
      for (const item of items) {
        this.nodes.set(item.node.id, { ...item.node })
        this.parents.set(item.node.id, container)
        if (isTreeFrame(item)) visit(item.children, item.flow, item.node.id)
      }
    }
    visit(tree.items, tree.flow, undefined)
  }

  /** id のノード（今の位置と大きさ）。扱っていなければ undefined */
  node(id: string): BoardNode | undefined {
    return this.nodes.get(id)
  }

  /** 扱っているノード（今の位置と大きさ） */
  allNodes(): BoardNode[] {
    return [...this.nodes.values()]
  }

  /** id のノードが入っている入れ物 */
  parentOf(id: string): ContainerId {
    return this.parents.get(id)
  }

  /** 入れ物の中身の id（並びの順） */
  children(container: ContainerId): readonly string[] {
    return this.childLists.get(container) ?? []
  }

  /** 入れ物の並びの向き（column・row・free のどれか） */
  flowOf(container: ContainerId): Flow {
    return this.flows.get(container) ?? 'column'
  }

  /** id のノードの中に入っているものの id（中の枠の中身も） */
  descendants(id: string): string[] {
    return this.children(id).flatMap((child) => [child, ...this.descendants(child)])
  }

  /** 新しいノードを入れ物の index 番目に入れる。枠なら中身のない枠として扱う（並びは縦 1 列） */
  addNode(node: BoardNode, container: ContainerId, index: number): void {
    this.nodes.set(node.id, { ...node })
    if (node.type === 'group') {
      this.childLists.set(node.id, [])
      this.flows.set(node.id, 'column')
      this.pads.set(node.id, { right: FLOW_GAP, bottom: FLOW_GAP, wasEmpty: true })
    }
    this.insert(node.id, container, index)
  }

  /** ノードを消す。枠なら中身も消す。抜いた所は並びに合わせて詰める */
  removeWithContents(id: string): string[] {
    const removed = [id, ...this.descendants(id)]
    this.detach(id)
    for (const each of removed) {
      this.nodes.delete(each)
      this.parents.delete(each)
      this.childLists.delete(each)
    }
    return removed
  }

  /** 枠だけを消す。中身はその場に残し、枠が入っていた入れ物の、枠のあった位置に入れる */
  removeFrameOnly(id: string): void {
    const container = this.parents.get(id)
    const list = this.listOf(container)
    const kids = this.children(id)
    list.splice(list.indexOf(id), 1, ...kids)
    for (const kid of kids) this.parents.set(kid, container)
    this.nodes.delete(id)
    this.parents.delete(id)
    this.childLists.delete(id)
  }

  /** ノードの大きさを変える（左上はそのまま）。後ろのものをずらし、入れ物の大きさを合わせる */
  resize(id: string, size: { width?: number; height?: number }): void {
    const node = this.nodes.get(id)
    if (node === undefined) return
    const before = boxOf(node)
    node.width = size.width ?? node.width
    node.height = size.height ?? node.height
    this.childResized(id, before)
  }

  /** ノードの中身以外の項目（文・名前・色）を変える。位置と大きさは resize で変える */
  update(id: string, change: (node: BoardNode) => void): void {
    const node = this.nodes.get(id)
    if (node !== undefined) change(node)
  }

  private listOf(container: ContainerId): string[] {
    let list = this.childLists.get(container)
    if (list === undefined) {
      list = []
      this.childLists.set(container, list)
    }
    return list
  }

  private box(id: string): Geometry {
    return boxOf(this.nodes.get(id)!)
  }

  /** ノードとその中身を dx・dy だけ動かす */
  private shift(id: string, dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return
    for (const each of [id, ...this.descendants(id)]) {
      const node = this.nodes.get(each)!
      node.x += dx
      node.y += dy
    }
  }

  /** 入れ物の中身の外の余白を、初めて触る前に覚える */
  private rememberPads(container: ContainerId): void {
    if (container === undefined || this.pads.has(container)) return
    const frame = this.nodes.get(container)!
    const list = this.children(container)
    if (list.length === 0) {
      this.pads.set(container, { right: FLOW_GAP, bottom: FLOW_GAP, wasEmpty: true })
      return
    }
    const boxes = list.map((id) => this.box(id))
    this.pads.set(container, {
      right: frame.x + frame.width - Math.max(...boxes.map(right)),
      bottom: frame.y + frame.height - Math.max(...boxes.map(bottom)),
      wasEmpty: false
    })
  }

  /** 中身の置き始めの位置（中身がないとき）。枠なら縁から FLOW_GAP 内側、盤面の一番上なら原点 */
  private innerStart(container: ContainerId): { x: number; y: number } {
    if (container === undefined) return { x: 0, y: 0 }
    const frame = this.nodes.get(container)!
    return { x: frame.x + FLOW_GAP, y: frame.y + FLOW_GAP }
  }

  /** id（新しいものか、detach で抜いたもの）を、入れ物の index 番目に入れて位置を決める（中身ごと動かす）。
   * 自由な置き方の入れ物では、index に関わらず今あるものの下に足す */
  insert(id: string, container: ContainerId, index: number): void {
    this.rememberPads(container)
    const list = this.listOf(container)
    const flow = this.flowOf(container)
    const node = this.nodes.get(id)!
    const boxes = list.map((each) => this.box(each))
    const start = this.innerStart(container)

    if (flow === 'free') {
      // 今あるものは動かさず、その下に足す（場所の指定は使わない）
      const x = boxes.length > 0 ? Math.min(...boxes.map((b) => b.x)) : start.x
      const y = boxes.length > 0 ? Math.max(...boxes.map(bottom)) + FLOW_GAP : start.y
      this.shift(id, x - node.x, y - node.y)
      list.push(id)
    } else {
      const axis = flow === 'row' ? 'x' : 'y'
      const cross = flow === 'row' ? 'y' : 'x'
      const gap = this.gapIn(list, axis, id)
      const crossStart = boxes.length > 0 ? Math.min(...boxes.map((b) => b[cross])) : start[cross]
      const mainStart =
        boxes.length === 0
          ? start[axis]
          : index === 0
            ? boxes[0][axis]
            : end(boxes[index - 1], axis) + gap
      const target = { x: 0, y: 0, [axis]: mainStart, [cross]: crossStart }
      this.shift(id, target.x - node.x, target.y - node.y)
      // 後ろのものを、足したものとの間が gap になるまでずらす（もともと空いていれば動かさない）
      if (index < boxes.length) {
        const push = end(this.box(id), axis) + gap - boxes[index][axis]
        if (push > 0) {
          for (const later of list.slice(index)) {
            this.shift(later, axis === 'x' ? push : 0, axis === 'y' ? push : 0)
          }
        }
      }
      list.splice(index, 0, id)
    }
    this.parents.set(id, container)
    this.fit(container)
  }

  /** id を入れ物から抜く（ノードは残す）。並びなら、後ろのものを詰めて抜いた所に寄せる */
  detach(id: string): void {
    const container = this.parents.get(id)
    this.rememberPads(container)
    const list = this.listOf(container)
    const index = list.indexOf(id)
    if (index < 0) return
    list.splice(index, 1)
    const flow = this.flowOf(container)
    const next = list[index]
    if (flow !== 'free' && next !== undefined) {
      const axis = flow === 'row' ? 'x' : 'y'
      const pull = this.box(id)[axis] - this.box(next)[axis]
      for (const later of list.slice(index)) {
        this.shift(later, axis === 'x' ? pull : 0, axis === 'y' ? pull : 0)
      }
    }
    this.parents.delete(id)
    this.fit(container)
  }

  /** id の大きさが before から変わったので、入れ物の中の後ろのものをずらし、入れ物の大きさを合わせる */
  private childResized(id: string, before: Geometry): void {
    const container = this.parents.get(id)
    this.rememberPads(container)
    const list = this.listOf(container)
    const flow = this.flowOf(container)
    const after = this.box(id)
    const later = list.slice(list.indexOf(id) + 1)
    if (flow === 'column') {
      const dy = bottom(after) - bottom(before)
      for (const each of later) this.shift(each, 0, dy)
    } else if (flow === 'row') {
      const dx = right(after) - right(before)
      for (const each of later) this.shift(each, dx, 0)
    } else {
      const dy = bottom(after) - bottom(before)
      if (dy > 0) this.pushDown(container, id, before, dy)
    }
    this.fit(container)
  }

  /** 自由な置き方の入れ物で、伸びた id の下にあって横の範囲が重なるものを、dy だけ下へずらす。
   * ずらしたものの下にあって横の範囲が重なるものも、一緒にずらす（下のものどうしの並びを保つ） */
  private pushDown(container: ContainerId, id: string, before: Geometry, dy: number): void {
    const below = this.children(container).filter(
      (other) => other !== id && this.box(other).y >= bottom(before)
    )
    const selected: Geometry[] = [before]
    const moving: string[] = []
    for (let added = true; added;) {
      added = false
      for (const other of below) {
        if (moving.includes(other)) continue
        const box = this.box(other)
        if (selected.some((each) => spansOverlap(each, box, 'x'))) {
          selected.push(box)
          moving.push(other)
          added = true
        }
      }
    }
    for (const other of moving) this.shift(other, 0, dy)
  }

  /** 枠の大きさを中身に合わせる。変わったら、その枠の入れ物へ伝える */
  private fit(container: ContainerId): void {
    if (container === undefined) return
    const frame = this.nodes.get(container)!
    const list = this.children(container)
    if (list.length === 0) return
    const remembered = this.pads.get(container)!
    const flow = this.flowOf(container)
    // 始めに中身がなかった枠と自由な置き方の枠は、中身が縁から FLOW_GAP 以内に来たときだけ伸ばす（縮めない）。
    // 縦 1 列は高さを、横 1 行は幅と高さを、始めの余白のまま中身に合わせる（縦 1 列の幅は伸ばすだけ）
    const growOnly = remembered.wasEmpty || flow === 'free'
    const pads = growOnly ? { right: FLOW_GAP, bottom: FLOW_GAP } : remembered
    const boxes = list.map((id) => this.box(id))
    const needWidth = Math.max(...boxes.map(right)) + pads.right - frame.x
    const needHeight = Math.max(...boxes.map(bottom)) + pads.bottom - frame.y
    const width = growOnly || flow === 'column' ? Math.max(frame.width, needWidth) : needWidth
    const height = growOnly ? Math.max(frame.height, needHeight) : needHeight
    if (width === frame.width && height === frame.height) return
    const before = boxOf(frame)
    frame.width = width
    frame.height = height
    this.childResized(container, before)
  }

  /** 並び list に足すときの、axis の向きの間隔。今の間隔のうち一番狭いものを MIN_GAP〜FLOW_GAP に収めたもの
   * （詰めた並びには詰めて足し、間の空いた並びにも FLOW_GAP より広くはあけない）。間隔がなければ FLOW_GAP。
   * 縦に積む並びで名前のある枠があれば、名前の分をあける */
  private gapIn(list: readonly string[], axis: 'x' | 'y', adding: string): number {
    const boxes = list.map((id) => this.box(id))
    const gaps = boxes.slice(1).map((box, index) => box[axis] - end(boxes[index], axis))
    const fitting = gaps.filter((gap) => gap >= 0)
    let gap =
      fitting.length > 0 ? Math.min(FLOW_GAP, Math.max(MIN_GAP, Math.min(...fitting))) : FLOW_GAP
    if (axis === 'y') {
      const labeled = [...list, adding].some((id) => {
        const node = this.nodes.get(id)
        return node?.type === 'group' && node.label !== undefined
      })
      if (labeled) gap = Math.max(gap, LABELED_FRAME_GAP)
    }
    return gap
  }

  /** 入れ物に新しい枠を入れるときの幅。中に枠があれば一番広い枠に、縦 1 列の枠なら中の幅いっぱいにそろえる */
  newFrameWidth(container: ContainerId): number {
    const frames = this.children(container)
      .map((id) => this.nodes.get(id)!)
      .filter((node): node is Frame => node.type === 'group')
    if (frames.length > 0) return Math.max(...frames.map((frame) => frame.width))
    if (container !== undefined && this.flowOf(container) === 'column') {
      const frame = this.nodes.get(container)!
      const boxes = this.children(container).map((id) => this.box(id))
      const left = boxes.length > 0 ? Math.min(...boxes.map((b) => b.x)) : frame.x + FLOW_GAP
      return Math.max(MIN_FRAME_WIDTH, frame.x + frame.width - FLOW_GAP - left)
    }
    return MIN_FRAME_WIDTH
  }
}

function boxOf(node: Geometry): Geometry {
  return { x: node.x, y: node.y, width: node.width, height: node.height }
}

function right(box: Geometry): number {
  return box.x + box.width
}

function bottom(box: Geometry): number {
  return box.y + box.height
}

function end(box: Geometry, axis: 'x' | 'y'): number {
  return axis === 'x' ? right(box) : bottom(box)
}

/** axis の向きの範囲が重なるか（触れているだけなら重ならない） */
function spansOverlap(a: Geometry, b: Geometry, axis: 'x' | 'y'): boolean {
  return a[axis] < end(b, axis) && b[axis] < end(a, axis)
}
