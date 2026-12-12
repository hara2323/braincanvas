// 枠の中の並べ方（`braincanvas edit` が使う）。入れる・抜く・大きさが変わる、のたびに位置を決め直す。
// - 枠の中の並びの向き（縦 1 列・横 1 行・自由な置き方）は、始めの位置から決めて守る。空の枠と新しい枠は縦 1 列。
//   盤面の一番上は、位置が並びに見えても、いつも自由な置き方として扱う（人が並べた枠を、並びとみなしてずらさないため）
// - 触った所より後ろのものだけを、増えた・減った分だけずらす。前のもの・並びの間隔は変えない
// - 枠の大きさは、中身に合わせて伸び縮みさせる（中身の外の余白は始めのまま）。伸び縮みは外側の枠へ順に伝える
// - 自由な置き方の枠と盤面の一番上では、今あるものを動かさない。足すものは、今あるものの下か、全部の上か、
//   相手の上・下・左・右に置く。相手との間に場所がなければ、相手の側を足りない分だけ下・右へずらす。
//   伸びたものの下にあって横の範囲が重なるもの・右にあって縦の範囲が重なるものは、伸びた分だけ下・右へずらす
//   （縮んでも寄せない。一度縮んでからまた伸びたときは、それまでで一番大きかったときを超えた分だけずらす）。
//   上・左に置いたものは、伸びたら、手前の空いている分だけ上・左へ伸ばす
// - 並べ方の値（layout）のある枠は、中身が変わるたびに、値どおりに並べ直す：中身を並びの順に、縁との間を余白、
//   中身どうしの間を間隔にして置き（縦 1 列は左、横 1 行は上にそろえる。格子は左から右へ列の数ずつ並べて折り返し、
//   ます目の左上にそろえる。列ごとに積むは、列ごとに上から積み、列の左にそろえる）、枠の大きさを中身にぴったり合わせる。
//   名前のある枠の上は、名前の分（40）より狭くあけない。そろえる値（stretch）があれば、中の枠の高さ（縦 1 列なら幅）を
//   一番大きいものにそろえる。値のない枠に値を付けるのは adopt（いつ付けるかは使う側が決める）
// - 列ごとに積む枠では、どの列に入るかを中身ごとに覚える（始めは位置で列に分ける）。空になった列は詰め、
//   空の列はいつも右の端に、列の数まで置く（幅はカードの幅）。列が列の数より多くなったら、多い分を一番右の列の下に入れる
// - 自由な置き方の値（flow: free）のある枠は、値のない自由な置き方の枠と同じに扱い、adopt で値を付けない

import { PLACEMENT_GAP } from './card-placement'
import type { Geometry } from './board-edit'
import {
  DEFAULT_LAYOUT_SPACING,
  isFlowLayout,
  layoutColumns,
  type Board,
  type BoardNode,
  type FlowFrameLayout,
  type FrameLayout
} from './board-model'
import { buildTree, isTreeFrame, stackColumnsOf, type Flow, type TreeNode } from './board-tree'

/** 並べるものの間と、枠の縁との間（盤面の座標）。足すときの間隔の上限でもある */
export const FLOW_GAP = PLACEMENT_GAP
/** 足すときの間隔の下限。今の並びの間隔がこれより狭くても、これだけあける */
const MIN_GAP = 20
/** 名前のある枠を縦に積むときの間隔の下限（名前は枠の上の外に出るため） */
const LABELED_FRAME_GAP = 40
/** 値を付けるとき、今の間隔・余白がこれより狭ければ詰めた値（TIGHT_SPACING）、そうでなければ
 * DEFAULT_LAYOUT_SPACING にする（値を 2 段に絞り、盤面の中で値をそろえる） */
const TIGHT_BELOW = 30
const TIGHT_SPACING = 20
/** 中身のない新しい枠の高さと、新しい枠の幅の下限（カードの幅 260 と両側の余白） */
export const EMPTY_FRAME_HEIGHT = 120
export const MIN_FRAME_WIDTH = 260 + 2 * FLOW_GAP
/** 列ごとに積む枠の空の列の幅（カードの幅） */
const EMPTY_COLUMN_WIDTH = MIN_FRAME_WIDTH - 2 * FLOW_GAP

/** 入れ物：枠の id か、盤面の一番上（undefined） */
export type ContainerId = string | undefined

/** 自由な置き方の入れ物で置く所：今あるものの下（end）か、全部の上（top）か、相手 ref の上・下・左・右 */
export type FreeSpot =
  | { side: 'end' }
  | { side: 'top' }
  | { side: 'above' | 'below' | 'leftOf' | 'rightOf'; ref: string }

/** 列ごとに積む枠で入れる所：左から column 本目の列（空でない列で数える）の index 番目。
 * fresh なら、その位置に新しい列を作って入れる（column 本目から右の列は 1 つ右へずれる）。
 * column が空でない列の数以上なら、右の端に新しい列を作る。列の数（値の columns）より多くは作らない
 * （作れないときは、column に一番近い列に入れる） */
export interface StackSpot {
  column: number
  index: number
  fresh?: boolean
}

type Axis = 'x' | 'y'

/** 枠の縁と中身の間の余白。始めに中身がなかった枠は、大きさを中身に合わせて伸ばすだけにする（縮めない） */
interface Pads {
  left: number
  top: number
  right: number
  bottom: number
  wasEmpty: boolean
}

const DEFAULT_PADS = { left: FLOW_GAP, top: FLOW_GAP, right: FLOW_GAP, bottom: FLOW_GAP }

export class FlowLayout {
  private readonly nodes = new Map<string, BoardNode>()
  private readonly parents = new Map<string, ContainerId>()
  private readonly childLists = new Map<ContainerId, string[]>()
  private readonly flows = new Map<ContainerId, Flow>()
  private readonly pads = new Map<string, Pads>()
  // 自由な置き方の入れ物の中で大きさの変わったノードの、それまでで一番遠い右端と下端
  private readonly reaches = new Map<string, { right: number; bottom: number }>()
  // 自由な置き方の入れ物で、相手の上（y）か左（x）に置いたノード。伸びたら、その向きの手前へ伸ばす
  private readonly anchors = new Map<string, Axis>()
  // 列ごとに積む枠にじかに入っているノードの、列の番号（並べ直すたびに、空でない列を左から 0, 1, … に振り直す）
  private readonly columnOf = new Map<string, number>()

  /** 位置の書いてあるノードで入れ子を組み立てる（位置のないノードは扱わない）。ノードは写しを持つ。
   * 盤面の一番上は、いつも自由な置き方にする */
  constructor(board: Board) {
    const tree = buildTree(board)
    const visit = (
      items: readonly TreeNode[],
      flow: Flow,
      container: ContainerId,
      layout?: FrameLayout
    ): void => {
      this.flows.set(container, layout?.flow ?? (flow === 'empty' ? 'column' : flow))
      this.childLists.set(
        container,
        items.map((item) => item.node.id)
      )
      for (const item of items) {
        this.nodes.set(item.node.id, { ...item.node })
        this.parents.set(item.node.id, container)
        if (isTreeFrame(item)) visit(item.children, item.flow, item.node.id, item.node.layout)
      }
      if (layout?.flow === 'stacks') {
        stackColumnsOf(
          items.map((item) => item.node),
          layout.columns ?? 1
        ).forEach((column, index) => {
          for (const node of column) this.columnOf.set(node.id, index)
        })
      }
    }
    visit(tree.items, 'free', undefined)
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

  /** 入れ物の並びの向きを変える（今ある中身は動かさない）。並べる値のある枠なら値の向きも変える
   * （並べ方の値のある枠を自由な置き方にはしない。自由な置き方の値の枠と、格子・列ごとに積むの枠の向きは変えない） */
  setFlow(container: ContainerId, flow: 'column' | 'row' | 'free'): void {
    const layout = this.layoutOf(container)
    if (layout !== undefined) {
      if (
        flow === 'free' ||
        layout.flow === 'free' ||
        layout.flow === 'grid' ||
        layout.flow === 'stacks'
      ) {
        throw new Error(
          '並べ方の値のある枠の向きを、自由な置き方・格子・列ごとに積むとの間で変えない'
        )
      }
      this.setLayout(container!, {
        flow,
        gap: layout.gap,
        padding: layout.padding,
        ...(layout.stretch === true ? { stretch: true } : {})
      })
    }
    this.flows.set(container, flow)
  }

  /** 入れ物の並べ方の値（自由な置き方の値も）。盤面の一番上と、値のない枠は undefined */
  layoutOf(container: ContainerId): FrameLayout | undefined {
    if (container === undefined) return undefined
    const node = this.nodes.get(container)
    return node?.type === 'group' ? node.layout : undefined
  }

  /** 入れ物の並べる値（縦 1 列・横 1 行）。値どおりに並べ直す枠かを見分ける。自由な置き方の値と値のない枠は undefined */
  flowLayoutOf(container: ContainerId): FlowFrameLayout | undefined {
    const layout = this.layoutOf(container)
    return isFlowLayout(layout) ? layout : undefined
  }

  /** 値のない縦 1 列・横 1 行の枠に、今の並びに合う並べ方の値を付ける（並べ直すのは、次に中身が変わったとき）。
   * 向きは今の向き。間隔は今の間隔の真ん中の値、余白は今の左の余白を見て、TIGHT_BELOW より狭ければ
   * TIGHT_SPACING、そうでなければ DEFAULT_LAYOUT_SPACING にする（測れなければ DEFAULT_LAYOUT_SPACING）。
   * 盤面の一番上、自由な置き方の枠、もう値のある枠（自由な置き方の値も）には何もしない。値を付けたら true */
  adopt(container: ContainerId): boolean {
    if (container === undefined || this.layoutOf(container) !== undefined) return false
    const flow = this.flowOf(container)
    if (this.nodes.get(container)?.type !== 'group' || flow === 'free' || flow === 'empty') {
      return false
    }
    this.setLayout(container, { flow, ...this.inferredSpacing(container) })
    return true
  }

  /** 枠の今の並びに合う間隔と余白（adopt で付ける値）。間隔は今の並びの向きの間隔の真ん中の値、余白は今の左の余白を見て、
   * TIGHT_BELOW より狭ければ TIGHT_SPACING、そうでなければ DEFAULT_LAYOUT_SPACING にする。
   * 測れなければ（自由な置き方の間隔、中身のない枠）DEFAULT_LAYOUT_SPACING */
  inferredSpacing(frameId: string): { gap: number; padding: number } {
    const frame = this.nodes.get(frameId)!
    const flow = this.flowOf(frameId)
    const boxes = this.children(frameId).map((id) => this.box(id))
    const axis: Axis = flow === 'row' ? 'x' : 'y'
    const gaps =
      flow === 'free' ? [] : boxes.slice(1).map((box, index) => box[axis] - end(boxes[index], axis))
    const snap = (value: number | undefined): number =>
      value !== undefined && value < TIGHT_BELOW ? TIGHT_SPACING : DEFAULT_LAYOUT_SPACING
    return {
      gap: snap(median(gaps)),
      padding: snap(boxes.length === 0 ? undefined : Math.min(...boxes.map((b) => b.x)) - frame.x)
    }
  }

  /** 枠の並べ方の値を layout にし、並べる値なら、すぐ値どおりに並べ直す（値が同じでも並べ直す）。
   * 自由な置き方の値なら、今あるものは動かさない。そろえる値を外したら、値のある中の枠を中身にぴったりの大きさに戻す。
   * ほかの向きから列ごとに積むにしたら、中身を今の位置で列に分ける（列ごとに積むのまま列の数を変えたら、
   * 列はそのままで、減った列の中身は一番右の列の下に入れる） */
  applyLayout(frameId: string, layout: FrameLayout): void {
    const before = this.flowLayoutOf(frameId)
    this.rememberChain(this.parents.get(frameId))
    this.setLayout(frameId, layout)
    this.flows.set(frameId, layout.flow)
    if (!isFlowLayout(layout)) return
    if (layout.flow === 'stacks' && before?.flow !== 'stacks') {
      // 値はもう列ごとに積むなので、覚えている列ではなく今の位置で分ける
      this.setStackColumns(frameId, this.positionStackColumns(frameId))
    }
    if (before?.stretch === true && layout.stretch !== true) {
      for (const id of this.children(frameId)) this.refit(id)
    }
    this.reflow(frameId)
  }

  /** 枠の並べ方の値を書く（ノードの写しの値を差し替える。読んだ盤面の値は変えない） */
  private setLayout(frameId: string, layout: FrameLayout): void {
    const frame = this.nodes.get(frameId)
    if (frame?.type === 'group') frame.layout = layout
  }

  /** id のノードの中に入っているものの id（中の枠の中身も） */
  descendants(id: string): string[] {
    return this.children(id).flatMap((child) => [child, ...this.descendants(child)])
  }

  /** 新しいノードを入れ物の where（並びなら何番目か、自由な置き方なら置く所）に入れる。枠なら中身のない枠として扱う
   * （並べ方の値があればその向き、なければ縦 1 列）。値のない新しい枠の余白は、同じ入れ物の中身のある枠に合わせ
   * （なければ FLOW_GAP）、中身を入れたらその余白で大きさを合わせる */
  addNode(node: BoardNode, container: ContainerId, where: number | FreeSpot | StackSpot): void {
    this.nodes.set(node.id, { ...node })
    if (node.type === 'group') {
      this.childLists.set(node.id, [])
      this.flows.set(node.id, node.layout?.flow ?? 'column')
      if (node.layout === undefined) {
        this.pads.set(node.id, { ...this.siblingPads(container, node.id), wasEmpty: false })
      }
    }
    this.insert(node.id, container, where)
  }

  /** ノードを消す。枠なら中身も消す。抜いた所は並びに合わせて詰める */
  removeWithContents(id: string): string[] {
    const removed = [id, ...this.descendants(id)]
    this.detach(id)
    for (const each of removed) {
      this.nodes.delete(each)
      this.parents.delete(each)
      this.childLists.delete(each)
      this.columnOf.delete(each)
    }
    return removed
  }

  /** 枠だけを消す。中身はその場に残し、枠が入っていた入れ物の、枠のあった位置に入れる
   * （列ごとに積む枠なら、枠のあった列の、枠のあった所）。入れ物に並べ方の値があれば、値どおりに並べ直す */
  removeFrameOnly(id: string): void {
    const container = this.parents.get(id)
    this.rememberChain(container)
    const list = this.listOf(container)
    const kids = this.children(id)
    const column = this.columnOf.get(id)
    list.splice(list.indexOf(id), 1, ...kids)
    for (const kid of kids) {
      this.parents.set(kid, container)
      if (column === undefined) this.columnOf.delete(kid)
      else this.columnOf.set(kid, column)
    }
    this.columnOf.delete(id)
    this.nodes.delete(id)
    this.parents.delete(id)
    this.childLists.delete(id)
    if (this.flowLayoutOf(container) !== undefined) this.reflow(container!)
  }

  /** ノードの大きさを変える（左上はそのまま）。後ろのものをずらし、入れ物の大きさを合わせる。
   * 枠なら、覚えていた中身の外の余白を捨てる（後で中身を入れたとき、変えた大きさを前の余白で戻さないように） */
  resize(id: string, size: { width?: number; height?: number }): void {
    const node = this.nodes.get(id)
    if (node === undefined) return
    this.rememberChain(this.parents.get(id))
    const before = boxOf(node)
    node.width = size.width ?? node.width
    node.height = size.height ?? node.height
    if (node.type === 'group') this.pads.delete(id)
    this.childResized(id, before)
  }

  /** ノードを x・y へ動かし（中身ごと）、入れ物の大きさを合わせる。ほかのものはずらさない（自由な置き方の所で使う） */
  moveTo(id: string, x: number, y: number): void {
    const node = this.nodes.get(id)
    if (node === undefined) return
    const container = this.parents.get(id)
    this.rememberChain(container)
    this.anchors.delete(id)
    this.shift(id, x - node.x, y - node.y)
    this.fit(container)
  }

  /** 枠の左上から、中身の一番右と一番下までの幅と高さ。中身がなければ undefined */
  contentExtent(frameId: string): { width: number; height: number } | undefined {
    const frame = this.nodes.get(frameId)!
    const boxes = this.children(frameId).map((id) => this.box(id))
    if (boxes.length === 0) return undefined
    return {
      width: Math.max(...boxes.map(right)) - frame.x,
      height: Math.max(...boxes.map(bottom)) - frame.y
    }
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
      const reach = this.reaches.get(each)
      if (reach !== undefined)
        this.reaches.set(each, { right: reach.right + dx, bottom: reach.bottom + dy })
    }
  }

  /** 入れ物とその外側の枠すべての、中身の外の余白を、中を変える前に覚える
   * （中の枠が伸びた後に外の枠の余白を測ると、伸びた分だけ余白を少なく見てしまうため） */
  private rememberChain(container: ContainerId): void {
    for (let each = container; each !== undefined; each = this.parents.get(each)) {
      this.rememberPads(each)
    }
  }

  /** 入れ物の中身の外の余白を、初めて触る前に覚える。中身のない枠は、同じ入れ物の中身のある枠の余白に合わせる */
  private rememberPads(container: ContainerId): void {
    if (container === undefined || this.pads.has(container)) return
    const measured = this.measurePads(container)
    this.pads.set(
      container,
      measured === undefined
        ? { ...this.siblingPads(this.parents.get(container), container), wasEmpty: true }
        : { ...measured, wasEmpty: false }
    )
  }

  /** 枠の縁と中身の間の、今の余白。中身がなければ undefined */
  private measurePads(frameId: string): Omit<Pads, 'wasEmpty'> | undefined {
    const frame = this.nodes.get(frameId)!
    const boxes = this.children(frameId).map((id) => this.box(id))
    if (boxes.length === 0) return undefined
    return {
      left: Math.min(...boxes.map((b) => b.x)) - frame.x,
      top: Math.min(...boxes.map((b) => b.y)) - frame.y,
      right: right(frame) - Math.max(...boxes.map(right)),
      bottom: bottom(frame) - Math.max(...boxes.map(bottom))
    }
  }

  /** 入れ物の中の、中身のある枠（except を除き、並びの順で最初のもの）の余白。なければ FLOW_GAP。
   * 盤面の一番上と自由な置き方の枠では、ほかの枠に合わせない（並んでいる仲間ではないため） */
  private siblingPads(container: ContainerId, except: string): Omit<Pads, 'wasEmpty'> {
    if (container === undefined || this.flowOf(container) === 'free') return DEFAULT_PADS
    for (const id of this.children(container)) {
      if (id === except || this.nodes.get(id)?.type !== 'group') continue
      const measured = this.measurePads(id)
      if (measured !== undefined) return measured
    }
    return DEFAULT_PADS
  }

  /** 中身の置き始めの位置（中身がないとき）。枠なら縁から余白の分だけ内側、盤面の一番上なら原点 */
  private innerStart(container: ContainerId): { x: number; y: number } {
    if (container === undefined) return { x: 0, y: 0 }
    const frame = this.nodes.get(container)!
    const pads = this.pads.get(container) ?? DEFAULT_PADS
    return { x: frame.x + pads.left, y: frame.y + pads.top }
  }

  /** 自由な置き方の入れ物で、上・左へ置いてよい所の端。枠なら縁から余白（FLOW_GAP より広ければ FLOW_GAP）だけ内側、
   * 盤面の一番上なら端はない */
  private innerLimit(container: ContainerId, axis: Axis): number {
    if (container === undefined) return -Infinity
    const frame = this.nodes.get(container)!
    const pads = this.pads.get(container) ?? DEFAULT_PADS
    return frame[axis] + Math.min(axis === 'x' ? pads.left : pads.top, FLOW_GAP)
  }

  /** id（新しいものか、detach で抜いたもの）を、入れ物の where に入れて位置を決める（中身ごと動かす）。
   * 並び（縦 1 列・横 1 行）には何番目かで入れる。自由な置き方の入れ物には置く所で入れ、番号なら今あるものの下に足す。
   * 列ごとに積む枠には列と列の中の番号（StackSpot）で入れる。番号なら、並びの順（左の列から）の何番目かとして入れる
   * （一番後ろなら、空でない一番右の列の下） */
  insert(id: string, container: ContainerId, where: number | FreeSpot | StackSpot): void {
    this.rememberChain(container)
    const list = this.listOf(container)
    const flow = this.flowOf(container)
    const node = this.nodes.get(id)!
    const boxes = list.map((each) => this.box(each))
    const start = this.innerStart(container)

    if (this.flowLayoutOf(container)?.flow === 'stacks') {
      if (isFreeSpot(where)) throw new Error('列ごとに積む枠には、列と番号か、何番目かで入れます')
      this.anchors.delete(id)
      this.insertIntoStack(id, container!, where)
    } else if (this.flowLayoutOf(container) !== undefined) {
      if (typeof where !== 'number') throw new Error('並べる値のある枠には、何番目かで入れます')
      this.anchors.delete(id)
      list.splice(where, 0, id)
    } else if (flow === 'free') {
      this.placeFree(id, container, isFreeSpot(where) ? where : { side: 'end' })
    } else {
      if (typeof where !== 'number') throw new Error('並びの入れ物には、何番目かで入れます')
      const index = where
      this.anchors.delete(id)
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

  /** 自由な置き方の入れ物で、id（まだ入れ物の並びにない）を spot に置き、並びの末尾に足す */
  private placeFree(id: string, container: ContainerId, spot: FreeSpot): void {
    const node = this.nodes.get(id)!
    const list = this.listOf(container)
    let target: { x: number; y: number }
    if (list.length === 0) {
      target = this.innerStart(container)
      this.anchors.delete(id)
    } else if (spot.side === 'end') {
      // 今あるものは動かさず、その下の左端に足す
      const boxes = list.map((each) => this.box(each))
      target = {
        x: Math.min(...boxes.map((b) => b.x)),
        y: Math.max(...boxes.map(bottom)) + FLOW_GAP
      }
      this.anchors.delete(id)
    } else {
      target = this.besideSpot(id, container, spot)
    }
    this.shift(id, target.x - node.x, target.y - node.y)
    list.push(id)
  }

  /** 相手（top なら今あるもの全部を囲む四角）の上・下・左・右に、間を FLOW_GAP あけて置く位置。
   * 相手より手前から始まっていて範囲の重なるもの（と枠の縁）は動かさず、間に場所がなければそのすぐ後に置く。
   * 相手の側（相手と、その先にあって範囲の重なるもの）は、置いたものとの間が FLOW_GAP になるまで先へずらす */
  private besideSpot(
    id: string,
    container: ContainerId,
    spot: Exclude<FreeSpot, { side: 'end' }>
  ): { x: number; y: number } {
    const node = this.nodes.get(id)!
    const axis: Axis = spot.side === 'leftOf' || spot.side === 'rightOf' ? 'x' : 'y'
    const cross: Axis = axis === 'x' ? 'y' : 'x'
    const forward = spot.side === 'below' || spot.side === 'rightOf'
    const others = this.children(container).filter((each) => each !== id)
    const ref =
      spot.side === 'top' ? boundsOf(others.map((each) => this.box(each))) : this.box(spot.ref)

    const placed: Geometry = { x: 0, y: 0, width: node.width, height: node.height }
    placed[cross] = ref[cross]
    placed[axis] = forward ? end(ref, axis) + FLOW_GAP : ref[axis] - FLOW_GAP - size(placed, axis)
    // ここより手前から始まるものは動かさない
    const threshold = forward ? end(ref, axis) : ref[axis]
    let earliest = this.innerLimit(container, axis)
    for (const other of others) {
      const box = this.box(other)
      if (box[axis] < threshold && spansOverlap(box, placed, cross)) {
        earliest = Math.max(earliest, end(box, axis) + FLOW_GAP)
      }
    }
    placed[axis] = Math.max(placed[axis], earliest)

    const ahead = others.filter((other) => this.box(other)[axis] >= threshold)
    const starts = ahead
      .map((other) => this.box(other))
      .filter((box) => spansOverlap(box, placed, cross))
      .map((box) => box[axis])
    const need = end(placed, axis) + FLOW_GAP - Math.min(...starts)
    if (need > 0) this.pushChain(ahead, placed, axis, need)

    if (forward) this.anchors.delete(id)
    else this.anchors.set(id, axis)
    return { x: placed.x, y: placed.y }
  }

  /** 上か左（axis の手前）に置いたノード id が before から伸びたとき、手前の空いている分だけ、伸びた分を手前へ戻す
   * （先のものを押さずに済むように）。手前から始まっていて範囲の重なるものと枠の縁までは、FLOW_GAP をあける */
  private growBack(id: string, container: ContainerId, before: Geometry, axis: Axis): void {
    const box = this.box(id)
    const grown = end(box, axis) - end(before, axis)
    if (grown <= 0) return
    const cross: Axis = axis === 'x' ? 'y' : 'x'
    let earliest = this.innerLimit(container, axis)
    for (const other of this.children(container)) {
      if (other === id) continue
      const each = this.box(other)
      if (each[axis] < box[axis] && spansOverlap(each, box, cross)) {
        earliest = Math.max(earliest, end(each, axis) + FLOW_GAP)
      }
    }
    const back = Math.min(grown, Math.max(0, box[axis] - earliest))
    // それまでで一番遠い右端・下端は、戻した分だけずらさない（先のものは、その端まではもう避けている）
    const reach = this.reaches.get(id)
    this.shift(id, axis === 'x' ? -back : 0, axis === 'y' ? -back : 0)
    if (reach !== undefined) this.reaches.set(id, reach)
  }

  /** id を入れ物から抜く（ノードは残す）。並びなら、後ろのものを詰めて抜いた所に寄せる */
  detach(id: string): void {
    const container = this.parents.get(id)
    this.rememberChain(container)
    const list = this.listOf(container)
    const index = list.indexOf(id)
    if (index < 0) return
    list.splice(index, 1)
    this.columnOf.delete(id)
    const flow = this.flowOf(container)
    const next = list[index]
    if (this.flowLayoutOf(container) === undefined && flow !== 'free' && next !== undefined) {
      const axis = flow === 'row' ? 'x' : 'y'
      const pull = this.box(id)[axis] - this.box(next)[axis]
      for (const later of list.slice(index)) {
        this.shift(later, axis === 'x' ? pull : 0, axis === 'y' ? pull : 0)
      }
    }
    this.parents.delete(id)
    this.fit(container)
  }

  /** id を入れ物から抜く（ノードは残す）。ほかのものは動かさず、入れ物の大きさも変えない
   * （人がアプリで動かしたものを、値のない入れ物から抜くとき。アプリは値のない入れ物を詰めないため） */
  release(id: string): void {
    const list = this.listOf(this.parents.get(id))
    const index = list.indexOf(id)
    if (index >= 0) list.splice(index, 1)
    this.parents.delete(id)
    this.columnOf.delete(id)
  }

  /** id の大きさが before から変わったので、入れ物の中の後ろのものをずらし、入れ物の大きさを合わせる */
  private childResized(id: string, before: Geometry): void {
    const container = this.parents.get(id)
    if (this.flowLayoutOf(container) !== undefined) {
      this.reflow(container!)
      return
    }
    this.rememberPads(container)
    const list = this.listOf(container)
    const flow = this.flowOf(container)
    const anchor = this.anchors.get(id)
    if (flow === 'free' && anchor !== undefined) this.growBack(id, container, before, anchor)
    const after = this.box(id)
    const later = list.slice(list.indexOf(id) + 1)
    if (flow === 'column') {
      const dy = bottom(after) - bottom(before)
      for (const each of later) this.shift(each, 0, dy)
    } else if (flow === 'row') {
      const dx = right(after) - right(before)
      for (const each of later) this.shift(each, dx, 0)
    } else {
      // 縮んでも寄せないので、それまでで一番大きかったときを超えた分だけずらす
      // （移すときの「抜いて縮む → 入れて伸びる」で、同じ分を 2 度ずらさないように）
      const seen = this.reaches.get(id) ?? { right: right(before), bottom: bottom(before) }
      const reach = {
        x: before.x,
        y: before.y,
        width: seen.right - before.x,
        height: seen.bottom - before.y
      }
      const dy = bottom(after) - seen.bottom
      if (dy > 0) this.push(container, id, reach, 'y', dy)
      const dx = right(after) - seen.right
      if (dx > 0) this.push(container, id, reach, 'x', dx)
      this.reaches.set(id, {
        right: Math.max(seen.right, right(after)),
        bottom: Math.max(seen.bottom, bottom(after))
      })
    }
    this.fit(container)
  }

  /** 自由な置き方の入れ物で、伸びた id の先（axis が y なら下、x なら右）にあって、もう一方の向きの範囲が
   * 重なるものを、amount だけその向きへずらす。ずらしたものの先にあって範囲が重なるものも、一緒にずらす
   * （先にあるものどうしの並びを保つ） */
  private push(
    container: ContainerId,
    id: string,
    before: Geometry,
    axis: Axis,
    amount: number
  ): void {
    const ahead = this.children(container).filter(
      (other) => other !== id && this.box(other)[axis] >= end(before, axis)
    )
    this.pushChain(ahead, before, axis, amount)
  }

  /** ahead のうち、seed ともう一方の向きの範囲が重なるものと、それと範囲の重なるもの（順にたどる）を、
   * amount だけ axis の向きへずらす */
  private pushChain(ahead: readonly string[], seed: Geometry, axis: Axis, amount: number): void {
    const cross = axis === 'y' ? 'x' : 'y'
    const selected: Geometry[] = [seed]
    const moving: string[] = []
    for (let added = true; added;) {
      added = false
      for (const other of ahead) {
        if (moving.includes(other)) continue
        const box = this.box(other)
        if (selected.some((each) => spansOverlap(each, box, cross))) {
          selected.push(box)
          moving.push(other)
          added = true
        }
      }
    }
    for (const other of moving) {
      this.shift(other, axis === 'x' ? amount : 0, axis === 'y' ? amount : 0)
    }
  }

  /** 並べる値のある枠の中を、値どおりに並べ直し、枠の大きさを中身にぴったり合わせる（左上は動かさない）。
   * そろえる値（stretch）があれば、先に中の枠の高さ（縦 1 列なら幅）を、中身で一番大きいものにそろえる。
   * 名前のある枠の上は、間隔・余白が LABELED_FRAME_GAP より狭くても LABELED_FRAME_GAP あける。
   * 中身がなければ、新しい枠と同じ大きさにする。大きさが変わったら、その枠の入れ物へ伝える */
  private reflow(frameId: string): void {
    const frame = this.nodes.get(frameId)
    const layout = this.flowLayoutOf(frameId)
    if (frame === undefined || layout === undefined) return
    this.arrangeContents(frameId, layout)
    const { width, height } = this.fittedSize(frameId, layout)
    if (width === frame.width && height === frame.height) return
    const before = boxOf(frame)
    frame.width = width
    frame.height = height
    this.childResized(frameId, before)
  }

  /** 並べる値のある枠の中身を、値どおりの位置に置く（そろえる値があれば、先に中の枠の大きさをそろえる）。
   * この枠の大きさは変えず、外へも伝えない */
  private arrangeContents(frameId: string, layout: FlowFrameLayout): void {
    if (layout.flow === 'grid') {
      this.arrangeGrid(frameId, layout)
      return
    }
    if (layout.flow === 'stacks') {
      this.arrangeStacks(frameId, layout)
      return
    }
    const frame = this.nodes.get(frameId)!
    const list = this.children(frameId)
    if (layout.stretch === true) {
      this.stretchFrames(list, layout.flow === 'row' ? 'height' : 'width')
    }
    const axis: Axis = layout.flow === 'row' ? 'x' : 'y'
    const cross: Axis = axis === 'x' ? 'y' : 'x'
    const start = { x: frame.x + layout.padding, y: frame.y + this.topPadding(frameId, layout) }
    let cursor = start[axis]
    for (const [index, id] of list.entries()) {
      if (index > 0) cursor += this.gapBefore(id, layout)
      const box = this.box(id)
      const target = { x: 0, y: 0, [axis]: cursor, [cross]: start[cross] }
      this.shift(id, target.x - box.x, target.y - box.y)
      cursor += size(box, axis)
    }
  }

  /** 並べる値のある枠なら、中身を値どおりに並べ、枠を中身にぴったりの大きさにする（左上は動かさず、外へは伝えない）。
   * ほかのものには何もしない */
  private refit(id: string): void {
    const node = this.nodes.get(id)
    const layout = this.flowLayoutOf(id)
    if (node === undefined || layout === undefined) return
    this.arrangeContents(id, layout)
    Object.assign(node, this.fittedSize(id, layout))
  }

  /** 列ごとに積むの中身を置く：左の列から、列ごとに上から積む（列の左にそろえる）。列の幅はその列で一番広いもの
   * （空の列は EMPTY_COLUMN_WIDTH）。先に列を詰め直す（空になった列を詰め、多い列を一番右の列の下に入れる）。
   * そろえる値があれば、先に中の枠の幅を同じ列で一番広いものにそろえる */
  private arrangeStacks(frameId: string, layout: FlowFrameLayout): void {
    const frame = this.nodes.get(frameId)!
    const lists = this.stackColumns(frameId)
    this.setStackColumns(frameId, lists)
    if (layout.stretch === true) {
      for (const ids of lists) this.stretchFrames(ids, 'width')
    }
    const top = frame.y + this.topPadding(frameId, layout)
    let x = frame.x + layout.padding
    for (const [index, ids] of lists.entries()) {
      if (index > 0) x += layout.gap
      let y = top
      for (const [row, id] of ids.entries()) {
        if (row > 0) y += this.gapBefore(id, layout)
        const box = this.box(id)
        this.shift(id, x - box.x, y - box.y)
        y += box.height
      }
      x += this.stackWidth(ids)
    }
  }

  /** 列ごとに積む枠の列（左から。列の中は上から下）。空の列は右の端に、列の数（値の columns）まで足す。
   * 覚えている列が列の数より多ければ、多い分の中身を列の順に、一番右の列の下に足して返す */
  stackColumns(frameId: string): string[][] {
    const layout = this.flowLayoutOf(frameId)
    const columns = layout === undefined ? 1 : layoutColumns(layout)
    const stored = new Map<number, string[]>()
    for (const id of this.children(frameId)) {
      const column = this.columnOf.get(id) ?? 0
      stored.set(column, [...(stored.get(column) ?? []), id])
    }
    const filled = [...stored.entries()].sort((a, b) => a[0] - b[0]).map(([, ids]) => ids)
    return withColumnCount(filled, columns)
  }

  /** 列ごとに積む枠にじかに入っている id の、列（空でない列を左から数える）と列の中の番号。ほかなら undefined */
  stackPlace(id: string): { column: number; index: number } | undefined {
    const container = this.parents.get(id)
    if (container === undefined || this.flowLayoutOf(container)?.flow !== 'stacks') return undefined
    const filled = this.stackColumns(container).filter((ids) => ids.length > 0)
    for (const [column, ids] of filled.entries()) {
      const index = ids.indexOf(id)
      if (index >= 0) return { column, index }
    }
    return undefined
  }

  /** 枠の中身を、空でない列に分けたもの。列ごとに積む枠なら覚えている列、ほかの枠なら今の位置で分けた列
   * （列の数で丸めない） */
  private filledStackColumns(frameId: string): string[][] {
    if (this.flowLayoutOf(frameId)?.flow === 'stacks') {
      return this.stackColumns(frameId).filter((ids) => ids.length > 0)
    }
    return this.positionStackColumns(frameId)
  }

  /** 枠の中身を、今の位置で列に分けたもの（列の数で丸めない） */
  private positionStackColumns(frameId: string): string[][] {
    const boxes = this.children(frameId).map((id) => ({ id, ...this.box(id) }))
    return stackColumnsOf(boxes, Number.MAX_SAFE_INTEGER).map((column) =>
      column.map((box) => box.id)
    )
  }

  /** 列ごとに積む枠の列を lists にする（並びの順を左の列から並べ直し、列の番号を左から 0, 1, … に振り直す。
   * 空の列は数えない） */
  private setStackColumns(frameId: string, lists: readonly (readonly string[])[]): void {
    const filled = lists.filter((ids) => ids.length > 0)
    const list = this.listOf(frameId)
    list.splice(0, list.length, ...filled.flat())
    filled.forEach((ids, column) => {
      for (const id of ids) this.columnOf.set(id, column)
    })
  }

  /** 列ごとに積む枠 frameId の where に id を入れる（並べ直すのは使う側） */
  private insertIntoStack(id: string, frameId: string, where: number | StackSpot): void {
    const layout = this.flowLayoutOf(frameId)!
    const lists = this.stackColumns(frameId)
      .filter((ids) => ids.length > 0)
      .map((ids) => [...ids])
    const spot = typeof where === 'number' ? stackSpotAt(lists, where) : where
    const room = lists.length < layoutColumns(layout)
    if (room && (spot.fresh === true || spot.column >= lists.length)) {
      lists.splice(Math.min(Math.max(spot.column, 0), lists.length), 0, [id])
    } else if (lists.length === 0) {
      lists.push([id])
    } else {
      const column = lists[Math.min(Math.max(spot.column, 0), lists.length - 1)]
      column.splice(Math.min(Math.max(spot.index, 0), column.length), 0, id)
    }
    this.setStackColumns(frameId, lists)
  }

  /** 列ごとに積む枠の列 ids の幅（一番広いもの。空の列は EMPTY_COLUMN_WIDTH） */
  private stackWidth(ids: readonly string[]): number {
    if (ids.length === 0) return EMPTY_COLUMN_WIDTH
    return Math.max(...ids.map((id) => this.box(id).width))
  }

  /** 列ごとに積む枠の列の幅を並べたものから、枠の幅を出す */
  private stacksWidth(widths: readonly number[], layout: FlowFrameLayout): number {
    return layout.padding * 2 + sum(widths) + layout.gap * (widths.length - 1)
  }

  /** 列ごとに積む枠を、中身にぴったり合わせた大きさ（高さは一番高い列で決まる） */
  private stacksSize(frameId: string, layout: FlowFrameLayout): { width: number; height: number } {
    const lists = this.stackColumns(frameId)
    const heights = lists.map((ids) =>
      ids.reduce(
        (total, id, row) =>
          total + (row > 0 ? this.gapBefore(id, layout) : 0) + this.box(id).height,
        0
      )
    )
    return {
      width: this.stacksWidth(
        lists.map((ids) => this.stackWidth(ids)),
        layout
      ),
      height: this.topPadding(frameId, layout) + Math.max(...heights) + layout.padding
    }
  }

  /** 格子の中身を置く：左から右へ列の数ずつ並べ、上から下へ折り返す。列の幅はその列で一番広いもの、行の高さは
   * その行で一番高いもので、中身はます目の左上にそろえる。そろえる値があれば、先に中の枠をます目の大きさにそろえる */
  private arrangeGrid(frameId: string, layout: FlowFrameLayout): void {
    const frame = this.nodes.get(frameId)!
    if (layout.stretch === true) {
      for (const id of this.children(frameId)) this.refit(id)
    }
    const grid = this.gridPlan(frameId, layout)
    let y = frame.y + grid.top
    for (const [rowIndex, row] of grid.rows.entries()) {
      y += grid.rowGaps[rowIndex]
      let x = frame.x + layout.padding
      for (const [column, id] of row.entries()) {
        if (column > 0) x += layout.gap
        const node = this.nodes.get(id)!
        if (layout.stretch === true && node.type === 'group') {
          node.width = grid.widths[column]
          node.height = grid.heights[rowIndex]
        }
        this.shift(id, x - node.x, y - node.y)
        x += grid.widths[column]
      }
      y += grid.heights[rowIndex]
    }
  }

  /** 格子のます目：行ごとの中身、列ごとの幅（その列で一番広いもの）、行ごとの高さ（その行で一番高いもの）、
   * 行の前の間（先頭の行は 0。名前のある枠のある行の前は、名前の分より狭くしない）、上の余白（先頭の行に名前のある枠があれば、
   * 名前の分より狭くしない）。columns は列の数（省けば値の列の数） */
  private gridPlan(
    frameId: string,
    layout: FlowFrameLayout,
    columns = layoutColumns(layout)
  ): { rows: string[][]; widths: number[]; heights: number[]; rowGaps: number[]; top: number } {
    const list = this.children(frameId)
    const rows: string[][] = []
    for (let index = 0; index < list.length; index += columns) {
      rows.push(list.slice(index, index + columns))
    }
    const widths = (rows[0] ?? []).map((_, column) =>
      Math.max(...rows.map((row) => (row[column] === undefined ? 0 : this.box(row[column]).width)))
    )
    const heights = rows.map((row) => Math.max(...row.map((id) => this.box(id).height)))
    const labeled = rows.map((row) => row.some((id) => this.isLabeledFrame(id)))
    const rowGaps = rows.map((_, index) =>
      index === 0 ? 0 : labeled[index] ? Math.max(layout.gap, LABELED_FRAME_GAP) : layout.gap
    )
    const top = labeled[0] === true ? Math.max(layout.padding, LABELED_FRAME_GAP) : layout.padding
    return { rows, widths, heights, rowGaps, top }
  }

  /** 格子を、中身にぴったり合わせた大きさ */
  private gridSize(
    frameId: string,
    layout: FlowFrameLayout,
    columns = layoutColumns(layout)
  ): { width: number; height: number } {
    const { widths, heights, rowGaps, top } = this.gridPlan(frameId, layout, columns)
    return {
      width: layout.padding * 2 + sum(widths) + layout.gap * (widths.length - 1),
      height: top + sum(heights) + sum(rowGaps) + layout.padding
    }
  }

  /** 枠を幅 width にするなら、何列にするのがよいか：列の数ごとに、間隔と余白を layout（省けば枠の並べる値）にした
   * 中身にぴったりの幅を出し、width に一番近いもの（同じなら少ない方）。1 から中身の数まで
   * （中身がないか、並べる値がなければ 1）。layout が列ごとに積むなら列ごとに積むの幅（今の列のまま、
   * 列を減らすなら多い分を一番右の列に入れ、増やすなら空の列を足す）、ほかは格子の幅で比べる */
  columnsForWidth(
    frameId: string,
    width: number,
    layout: FlowFrameLayout | undefined = this.flowLayoutOf(frameId)
  ): number {
    const count = this.children(frameId).length
    if (layout === undefined || count === 0) return 1
    const filled = layout.flow === 'stacks' ? this.filledStackColumns(frameId) : []
    const widthFor = (columns: number): number =>
      layout.flow === 'stacks'
        ? this.stacksWidth(
            withColumnCount(filled, columns).map((ids) => this.stackWidth(ids)),
            layout
          )
        : this.gridSize(frameId, layout, columns).width
    let best = 1
    let bestDistance = Infinity
    for (let columns = 1; columns <= count; columns++) {
      const distance = Math.abs(widthFor(columns) - width)
      if (distance < bestDistance) {
        best = columns
        bestDistance = distance
      }
    }
    return best
  }

  /** 並べる値のある枠を、中身にぴったり合わせた大きさ。中身の今の大きさから決める（中身の位置には頼らない）。
   * 中身がなければ、新しい枠と同じ大きさ */
  private fittedSize(frameId: string, layout: FlowFrameLayout): { width: number; height: number } {
    const list = this.children(frameId)
    if (list.length === 0) return { width: MIN_FRAME_WIDTH, height: EMPTY_FRAME_HEIGHT }
    if (layout.flow === 'grid') return this.gridSize(frameId, layout)
    if (layout.flow === 'stacks') return this.stacksSize(frameId, layout)
    const axis: Axis = layout.flow === 'row' ? 'x' : 'y'
    const cross: Axis = axis === 'x' ? 'y' : 'x'
    const boxes = list.map((id) => this.box(id))
    let along = 0
    for (const [index, id] of list.entries()) {
      if (index > 0) along += this.gapBefore(id, layout)
      along += size(boxes[index], axis)
    }
    const across = Math.max(...boxes.map((box) => size(box, cross)))
    const top = this.topPadding(frameId, layout)
    const { padding } = layout
    return layout.flow === 'row'
      ? { width: padding + along + padding, height: top + across + padding }
      : { width: padding + across + padding, height: top + along + padding }
  }

  /** 並べる値のある枠の上の余白。縦 1 列は先頭が、列ごとに積むはどれかの列の先頭が、横 1 行はどれかが
   * 名前のある枠なら、名前の分（LABELED_FRAME_GAP）より狭くしない */
  private topPadding(frameId: string, layout: FlowFrameLayout): number {
    const list = this.children(frameId)
    const labeled =
      layout.flow === 'column'
        ? this.isLabeledFrame(list[0])
        : layout.flow === 'stacks'
          ? this.stackColumns(frameId).some((ids) => this.isLabeledFrame(ids[0]))
          : list.some((id) => this.isLabeledFrame(id))
    return labeled ? Math.max(layout.padding, LABELED_FRAME_GAP) : layout.padding
  }

  /** 並べる値のある枠の中で、id の前にあける間隔。縦に積む所（縦 1 列・列ごとに積むの列）の名前のある枠の前は、
   * 名前の分（LABELED_FRAME_GAP）より狭くしない */
  private gapBefore(id: string, layout: FlowFrameLayout): number {
    return (layout.flow === 'column' || layout.flow === 'stacks') && this.isLabeledFrame(id)
      ? Math.max(layout.gap, LABELED_FRAME_GAP)
      : layout.gap
  }

  private isLabeledFrame(id: string | undefined): boolean {
    const node = id === undefined ? undefined : this.nodes.get(id)
    return node?.type === 'group' && node.label !== undefined
  }

  /** 並びの中の枠の dimension（高さか幅）を、中身（カードも数える）で一番大きいものにそろえる（左上は動かさない）。
   * 並べる値のある枠は、先に中身を値どおりに並べて中身にぴったりの大きさにしてから比べる
   * （並べずに縮めると、人が動かした中身が枠からはみ出し、別の枠の中身と読まれるため）。
   * 値のない枠は今の大きさで比べる（人が決めた大きさと、そろえて伸びた大きさを見分けられないので、一度伸びたら縮まない） */
  private stretchFrames(list: readonly string[], dimension: 'width' | 'height'): void {
    if (list.length === 0) return
    for (const id of list) this.refit(id)
    const target = Math.max(...list.map((id) => this.nodes.get(id)![dimension]))
    for (const id of list) {
      const node = this.nodes.get(id)!
      if (node.type === 'group') node[dimension] = target
    }
  }

  /** 枠の大きさを中身に合わせる。変わったら、その枠の入れ物へ伝える */
  private fit(container: ContainerId): void {
    if (container === undefined) return
    if (this.flowLayoutOf(container) !== undefined) {
      this.reflow(container)
      return
    }
    const frame = this.nodes.get(container)!
    const list = this.children(container)
    if (list.length === 0) return
    const pads = this.pads.get(container)!
    const flow = this.flowOf(container)
    const boxes = list.map((id) => this.box(id))
    const contentRight = Math.max(...boxes.map(right))
    const contentBottom = Math.max(...boxes.map(bottom))
    // 縦 1 列は高さを、横 1 行は幅と高さを、始めの余白のまま中身に合わせる。
    // 伸ばすだけの向き（始めに中身がなかった枠と自由な置き方の枠の両方、縦 1 列の幅）は、中身が縁から
    // 余白（FLOW_GAP より広ければ FLOW_GAP）の内に来たときだけ伸ばす。空いた余白は中身を入れる所として使う
    const growOnly = pads.wasEmpty || flow === 'free'
    const grow = (size: number, contentEnd: number, start: number, pad: number): number =>
      Math.max(size, contentEnd + Math.min(pad, FLOW_GAP) - start)
    const width =
      growOnly || flow === 'column'
        ? grow(frame.width, contentRight, frame.x, pads.right)
        : contentRight + pads.right - frame.x
    const height = growOnly
      ? grow(frame.height, contentBottom, frame.y, pads.bottom)
      : contentBottom + pads.bottom - frame.y
    if (width === frame.width && height === frame.height) return
    const before = boxOf(frame)
    frame.width = width
    frame.height = height
    this.childResized(container, before)
  }

  /** 並び list に足すときの、axis の向きの間隔。今の間隔のうち一番狭いものを MIN_GAP〜FLOW_GAP に収めたもの
   * （詰めた並びには詰めて足し、間の空いた並びにも FLOW_GAP より広くはあけない）。間隔がなければ FLOW_GAP。
   * 縦に積む並びで名前のある枠があれば、名前の分をあける */
  private gapIn(list: readonly string[], axis: Axis, adding: string): number {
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
}

function isFreeSpot(where: number | FreeSpot | StackSpot): where is FreeSpot {
  return typeof where === 'object' && 'side' in where
}

/** 空でない列 filled を、columns 本の列にする：多ければ多い分の中身を列の順に columns 本目の列の下に足し、
 * 少なければ空の列を右に足す */
function withColumnCount(filled: readonly string[][], columns: number): string[][] {
  const limit = Math.max(1, columns)
  const lists =
    filled.length <= limit
      ? filled.map((ids) => [...ids])
      : [...filled.slice(0, limit - 1).map((ids) => [...ids]), filled.slice(limit - 1).flat()]
  while (lists.length < limit) lists.push([])
  return lists
}

/** 空でない列 lists で、並びの順（左の列から）の index 番目に入れる所。一番後ろなら、一番右の列の下 */
function stackSpotAt(lists: readonly (readonly string[])[], index: number): StackSpot {
  let start = 0
  for (const [column, ids] of lists.entries()) {
    if (index < start + ids.length) return { column, index: Math.max(0, index - start) }
    start += ids.length
  }
  const last = Math.max(0, lists.length - 1)
  return { column: last, index: lists[last]?.length ?? 0 }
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

function end(box: Geometry, axis: Axis): number {
  return axis === 'x' ? right(box) : bottom(box)
}

function size(box: Geometry, axis: Axis): number {
  return axis === 'x' ? box.width : box.height
}

/** 数の真ん中の値（数が偶数個なら、真ん中の 2 つの平均）。数がなければ undefined */
function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** 四角すべてを囲む四角（四角は 1 つ以上） */
function boundsOf(boxes: readonly Geometry[]): Geometry {
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map(right)) - x,
    height: Math.max(...boxes.map(bottom)) - y
  }
}

/** axis の向きの範囲が重なるか（触れているだけなら重ならない） */
function spansOverlap(a: Geometry, b: Geometry, axis: Axis): boolean {
  return a[axis] < end(b, axis) && b[axis] < end(a, axis)
}
