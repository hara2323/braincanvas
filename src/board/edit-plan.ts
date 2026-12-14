// `braincanvas edit` の操作を盤面に当てる。座標は flow-layout の決まりで決め、
// ファイルへの書き換えは、アプリの編集と同じ編集の並び（board-edit）にする（アプリが扱わない項目やノードはそのまま残る）。
// 作る枠には並べ方の値（縦 1 列・間隔 40・余白 40）を付ける。値のない縦 1 列・横 1 行の枠は、中身を変えたら
// （入れた・抜いた・消した・中のカードの文を変えた）、今の並びに合う値を付けて並べ直す。
// どれか 1 つの操作でも当てられなければ、どれも当てずに、わけを返す

import { alignNodes } from './align-nodes'
import { boxesOverlap, createId, sameJson, type BoardEdit, type Geometry } from './board-edit'
import {
  DEFAULT_LAYOUT_SPACING,
  hasColumns,
  layoutColumns,
  type Board,
  type BoardNode,
  type Card,
  type Frame,
  type Line,
  type LineEnd
} from './board-model'
import { describeLayout, firstLine } from './board-outline'
import type { EditOp, LineArrow, Position, PutItem } from './edit-ops'
import {
  EMPTY_FRAME_HEIGHT,
  FlowLayout,
  MIN_FRAME_WIDTH,
  type ContainerId,
  type FreeSpot,
  type StackSpot
} from './flow-layout'

/** 新しいカードの幅（アプリで足すときと同じ） */
export const NEW_CARD_WIDTH = 260
/** 中身から決めるカードの高さの下限と上限（アプリが大きさのないカードを置くときと同じ。上限を超える分は切れて見える）。
 * 文を変えるカードは、今の高さが上限より高ければ（人が広げた）、今の高さまで伸ばす */
export const MIN_CARD_HEIGHT = 60
export const MAX_CARD_HEIGHT = 400
/** resize で変えられる大きさの下限（アプリで大きさを変えるときと同じ） */
export const MIN_RESIZED_CARD_WIDTH = 120
export const MIN_RESIZED_FRAME = { width: 160, height: 100 }
/** resize で枠を縮めるとき、中身と縁の間に残す幅（今それより狭ければ、今の幅まで） */
const RESIZE_INNER_MARGIN = 20

/** 高さを測るカード：文と幅 */
export interface MeasureRequest {
  text: string
  width: number
}

export interface PlanOptions {
  /** カードの文と幅から、表示したときの中身の高さ（先に measureRequests のものを測っておく）。
   * 下限と上限には、ここで収める */
  heightOf: (text: string, width: number) => number | undefined
  /** 新しいノードや線の id（テストで決まった id にするため） */
  newId?: (used: ReadonlySet<string>) => string
}

/** 作ったもの。name は人と Claude が見分けるための名前（カードは 1 行目、枠は名前） */
export interface CreatedItem {
  id: string
  kind: 'card' | 'frame' | 'line'
  key?: string
  name: string
}

export interface EditCounts {
  /** 入れた・移した、今あるカードと枠 */
  moved: number
  deletedCards: number
  deletedFrames: number
  /** 消した線（消したノードにつながっていた線も含む） */
  deletedLines: number
  texts: number
  colors: number
  renames: number
  resized: number
  aligned: number
  /** 操作で直に動かしたもの以外で、ずらしたか大きさを合わせたもの */
  reflowed: number
}

export interface EditPlan {
  edits: BoardEdit[]
  created: CreatedItem[]
  counts: EditCounts
  /** 足したか、位置・大きさ・中身の変わったノード */
  changed: Set<string>
  /** 操作が直に触ったノード（作ったもの・入れたもの・文などを変えたもの・線の両端）と、
   * 入れた先・取り出した元・消したものの入っていた枠。当て終えた盤面にあるものだけ */
  touched: Set<string>
}

export type PlanResult = { ok: true; plan: EditPlan } | { ok: false; error: string }

/** 測った高さを引くための鍵（同じ文と幅のカードは同じ高さ） */
export function measureKey(text: string, width: number): string {
  return `${width}\n${text}`
}

/** 操作を当てる前に高さを測っておくカード（新しいカード、文を変えるカード、幅を変えるカード）。同じものは 1 つにする。
 * 新しいカードの幅は置く所で決まるので、仮の高さで操作を一度当ててみて、高さを聞かれた文と幅を集める
 * （幅は高さで変わらない）。当てられない操作があれば、そこまでの分を返す（わけは本当に当てるときに出す） */
export function measureRequests(board: Board, ops: readonly EditOp[]): MeasureRequest[] {
  const requests = new Map<string, MeasureRequest>()
  const planner = new Planner(board, {
    heightOf: (text, width) => {
      requests.set(measureKey(text, width), { text, width })
      return MIN_CARD_HEIGHT
    }
  })
  for (const op of ops) {
    if (planner.apply(op) !== undefined) break
  }
  return [...requests.values()]
}

/** 操作を盤面に当てた結果（ファイルへの編集の並びと、作ったもの・数）。当てられなければ、わけを返す */
export function planEdits(board: Board, ops: readonly EditOp[], options: PlanOptions): PlanResult {
  const planner = new Planner(board, options)
  for (const [index, op] of ops.entries()) {
    const error = planner.apply(op)
    if (error !== undefined) {
      return { ok: false, error: `${index + 1} 番目の操作（${op.op}）：${error}` }
    }
  }
  return { ok: true, plan: planner.finish() }
}

/** 操作を順に当てる。当てられなければ、わけ（文字）を返す */
class Planner {
  private readonly layout: FlowLayout
  private readonly lines: Map<string, Line>
  private readonly keys = new Map<string, string>()
  private readonly used: Set<string>
  private readonly unplaced: Set<string>
  private readonly created: CreatedItem[] = []
  private readonly removedNodes = new Set<string>()
  private readonly removedLines = new Set<string>()
  // 操作で直に入れた・移した・文を変えたもの（ずらしたものの数に入れない）
  private readonly direct = new Set<string>()
  private readonly movedFrames = new Set<string>()
  private readonly touched = new Set<string>()
  private readonly counts: EditCounts = {
    moved: 0,
    deletedCards: 0,
    deletedFrames: 0,
    deletedLines: 0,
    texts: 0,
    colors: 0,
    renames: 0,
    resized: 0,
    aligned: 0,
    reflowed: 0
  }
  private readonly newId: (used: ReadonlySet<string>) => string

  constructor(
    private readonly board: Board,
    private readonly options: PlanOptions
  ) {
    this.layout = new FlowLayout(board)
    this.lines = new Map(board.edges.map((line) => [line.id, { ...line }]))
    this.used = new Set([...board.nodes.map((n) => n.id), ...board.edges.map((l) => l.id)])
    this.unplaced = new Set(
      board.nodes.filter((node) => node.missing?.position === true).map((node) => node.id)
    )
    this.newId = options.newId ?? createId
  }

  apply(op: EditOp): string | undefined {
    switch (op.op) {
      case 'frame':
        return this.addFrame(op)
      case 'put':
        return this.put(op)
      case 'delete':
        return this.remove(op)
      case 'text':
        return this.setText(op)
      case 'color':
        return this.setColor(op)
      case 'rename':
        return this.rename(op)
      case 'layout':
        return this.setLayout(op)
      case 'resize':
        return this.resize(op)
      case 'align':
        return this.alignItems(op)
      case 'line':
        return this.addLine(op)
    }
  }

  private addFrame(op: Extract<EditOp, { op: 'frame' }>): string | undefined {
    const container = this.container(op.in, op.position)
    if ('error' in container) return container.error
    const position = this.arrange(container.id, op.position, [])
    if (typeof position === 'string') return position
    this.layout.adopt(container.id)
    const index =
      this.layout.flowOf(container.id) === 'free'
        ? undefined
        : this.whereFor(container.id, position)
    if (typeof index === 'string') return index
    const keyError = this.checkKey(op.key)
    if (keyError !== undefined) return keyError
    const id = this.createdId()
    const label = op.label?.trim() === '' ? undefined : op.label
    const frame: Frame = {
      id,
      type: 'group',
      x: 0,
      y: 0,
      width: MIN_FRAME_WIDTH,
      height: EMPTY_FRAME_HEIGHT,
      ...(label === undefined ? {} : { label }),
      ...(op.color === undefined ? {} : { color: op.color }),
      layout: { flow: 'column', gap: DEFAULT_LAYOUT_SPACING, padding: DEFAULT_LAYOUT_SPACING }
    }
    this.layout.addNode(frame, container.id, index ?? freeSpots([id], position)[0][1])
    this.touch(id, container.id)
    this.register(op.key, id)
    this.created.push({
      id,
      kind: 'frame',
      ...(op.key === undefined ? {} : { key: op.key }),
      name: frameName(label)
    })
    return undefined
  }

  private put(op: Extract<EditOp, { op: 'put' }>): string | undefined {
    const container = this.container(op.in, op.position)
    if ('error' in container) return container.error
    // 入れる今あるもの（並び方を決めるとき、入れ物の中身として数えない）
    const moving: string[] = []
    for (const item of op.items) {
      if (typeof item !== 'string') continue
      const found = this.resolveNode(item)
      if (typeof found === 'object') return found.error
      moving.push(found)
    }
    const position = this.arrange(container.id, op.position, moving)
    if (typeof position === 'string') return position
    this.layout.adopt(container.id)
    const width = this.newCardWidth(container.id, position, moving)
    if (this.layout.flowOf(container.id) === 'free') {
      return this.putFree(op.items, container.id, position, width)
    }
    let previous: string | undefined
    for (const item of op.items) {
      const taken = this.take(item, container.id, width)
      if (typeof taken === 'string') return taken
      const index =
        previous === undefined
          ? this.whereFor(container.id, position)
          : this.nextAfter(container.id, previous)
      if (typeof index === 'string') return index
      this.place(taken, container.id, index)
      previous = taken.id
    }
    return undefined
  }

  /** 自由な置き方の入れ物に入れる。入れるものを先にすべて抜くか作るかしてから、書いた順に並ぶように置く */
  private putFree(
    items: readonly PutItem[],
    container: ContainerId,
    position: Position,
    width: number
  ): string | undefined {
    const taken: Taken[] = []
    for (const item of items) {
      const each = this.take(item, container, width)
      if (typeof each === 'string') return each
      taken.push(each)
    }
    const byId = new Map(taken.map((each) => [each.id, each]))
    for (const [id, spot] of freeSpots(
      taken.map((each) => each.id),
      position
    )) {
      this.place(byId.get(id)!, container, spot)
    }
    return undefined
  }

  /** 入れ物の position に作る新しいカードの幅。上・下（縦 1 列と列ごとに積むでは before・after も）に置く相手が
   * カードなら、その幅。縦 1 列か列ごとに積むの列に入れるなら、その列のカード（入れるもの・移すものは除く）の幅が
   * みな同じならその幅。ほかは NEW_CARD_WIDTH（表や幅のそろった列に足したカードだけが細くならないように。
   * Claude は outline からカードの幅を知れないので、自分では合わせられない） */
  private newCardWidth(
    container: ContainerId,
    position: Position,
    moving: readonly string[]
  ): number {
    const flow = this.layout.flowOf(container)
    const side = 'side' in position ? position.side : undefined
    const found = 'side' in position ? this.resolveNode(position.ref) : undefined
    const ref = typeof found === 'string' ? found : undefined
    const vertical =
      side === 'above' ||
      side === 'below' ||
      ((side === 'before' || side === 'after') && (flow === 'column' || flow === 'stacks'))
    const refNode = ref === undefined ? undefined : this.layout.node(ref)
    if (vertical && refNode?.type === 'text') return refNode.width

    const sameWidth = (ids: readonly string[]): number => {
      const widths = new Set<number>()
      for (const id of ids) {
        const node = this.layout.node(id)
        if (node?.type === 'text' && !moving.includes(id)) widths.add(node.width)
      }
      return widths.size === 1 ? [...widths][0] : NEW_CARD_WIDTH
    }
    if (flow === 'column') return sameWidth(this.layout.children(container))
    if (flow !== 'stacks' || container === undefined) return NEW_CARD_WIDTH
    const filled = this.layout.stackColumns(container).filter((ids) => ids.length > 0)
    const place = ref === undefined ? undefined : this.layout.stackPlace(ref)
    const column =
      side === undefined
        ? 'at' in position && position.at === 'start'
          ? 0
          : filled.length - 1
        : place === undefined
          ? undefined
          : place.column + (side === 'leftOf' ? -1 : side === 'rightOf' ? 1 : 0)
    // 新しく作る列なら、くらべるカードがない
    return column === undefined || filled[column] === undefined
      ? NEW_CARD_WIDTH
      : sameWidth(filled[column])
  }

  /** 入れるものを用意する：今あるものなら入っている所から抜き、新しいカードなら幅 width で作る（まだどこにも入れない） */
  private take(item: PutItem, container: ContainerId, width: number): Taken | string {
    if (typeof item === 'string') {
      const found = this.resolveNode(item)
      if (typeof found === 'object') return found.error
      const node = this.layout.node(found)!
      if (node.type === 'group') {
        if (found === container || this.layout.descendants(found).includes(container ?? '')) {
          return `${describe(node)}を、その枠自身かその中には入れられません`
        }
        this.movedFrames.add(found)
      }
      this.touch(this.layout.parentOf(found))
      this.layout.adopt(this.layout.parentOf(found))
      this.layout.detach(found)
      this.counts.moved++
      return { id: found }
    }
    const measured = this.options.heightOf(item.text, width)
    if (measured === undefined) return `カードの高さを測れていません：${firstLine(item.text)}`
    const height = clampHeight(measured, MAX_CARD_HEIGHT)
    const keyError = this.checkKey(item.key)
    if (keyError !== undefined) return keyError
    const id = this.createdId()
    const card: Card = {
      id,
      type: 'text',
      text: item.text,
      x: 0,
      y: 0,
      width,
      height,
      ...(item.color === undefined ? {} : { color: item.color })
    }
    this.register(item.key, id)
    this.created.push({
      id,
      kind: 'card',
      ...(item.key === undefined ? {} : { key: item.key }),
      name: firstLine(item.text)
    })
    return { id, card }
  }

  /** 用意したものを、入れ物の where（並びなら何番目か、列ごとに積むなら列と番号、自由な置き方なら置く所）に入れる */
  private place(taken: Taken, container: ContainerId, where: number | FreeSpot | StackSpot): void {
    if (taken.card === undefined) this.layout.insert(taken.id, container, where)
    else this.layout.addNode(taken.card, container, where)
    for (const each of [taken.id, ...this.layout.descendants(taken.id)]) this.direct.add(each)
    this.touch(taken.id, container)
  }

  private remove(op: Extract<EditOp, { op: 'delete' }>): string | undefined {
    const line = this.resolveLine(op.id)
    if (line !== undefined) {
      this.touch(this.lines.get(line)!.fromNode, this.lines.get(line)!.toNode)
      this.lines.delete(line)
      if (!this.isCreated(line)) this.removedLines.add(line)
      this.counts.deletedLines++
      return undefined
    }
    const found = this.resolveNode(op.id)
    if (typeof found === 'object') return found.error
    const node = this.layout.node(found)!
    // 消すものの種類は、消す前に覚えておく（同じ操作の並びで作ったものもあるため）
    const kinds = new Map(
      [found, ...this.layout.descendants(found)].map((id) => [id, this.layout.node(id)!.type])
    )
    this.touch(this.layout.parentOf(found))
    // 消す前に値を付ける（今の並びから値を決めるため。消せないと分かったら、当てた結果ごと捨てる）
    this.layout.adopt(this.layout.parentOf(found))
    let removed: string[]
    if (node.type === 'text') {
      if (op.was === undefined) {
        return `カードを消すときは、was に outline で見た 1 行目を書いてください（${node.id}）`
      }
      const mismatch = checkWas(node, op.was)
      if (mismatch !== undefined) return mismatch
      removed = this.layout.removeWithContents(found)
    } else if (op.contents) {
      removed = this.layout.removeWithContents(found)
    } else {
      this.layout.removeFrameOnly(found)
      removed = [found]
    }
    for (const id of removed) {
      if (kinds.get(id) === 'text') this.counts.deletedCards++
      else this.counts.deletedFrames++
      if (!this.isCreated(id)) this.removedNodes.add(id)
    }
    // 消したノードにつながっていた線も消す（ファイルでは、ノードを消す編集が一緒に消す）
    for (const [id, each] of this.lines) {
      if (removed.includes(each.fromNode) || removed.includes(each.toNode)) {
        this.lines.delete(id)
        this.counts.deletedLines++
      }
    }
    return undefined
  }

  private setText(op: Extract<EditOp, { op: 'text' }>): string | undefined {
    const found = this.resolveNode(op.id)
    if (typeof found === 'object') return found.error
    const node = this.layout.node(found)!
    if (node.type !== 'text') return `${describe(node)}はカードではありません`
    const mismatch = checkWas(node, op.was)
    if (mismatch !== undefined) return mismatch
    const measured = this.options.heightOf(op.text, node.width)
    if (measured === undefined) return `カードの高さを測れていません：${firstLine(op.text)}`
    const height = clampHeight(measured, Math.max(MAX_CARD_HEIGHT, node.height))
    this.layout.update(found, (each) => {
      if (each.type === 'text') each.text = op.text
    })
    this.layout.adopt(this.layout.parentOf(found))
    this.layout.resize(found, { height })
    this.direct.add(found)
    this.touch(found)
    this.counts.texts++
    return undefined
  }

  private setColor(op: Extract<EditOp, { op: 'color' }>): string | undefined {
    const apply = <T extends { color?: string }>(target: T): void => {
      if (op.color === null) delete target.color
      else target.color = op.color
    }
    const line = this.resolveLine(op.id)
    if (line !== undefined) {
      const target = this.lines.get(line)!
      apply(target)
      this.touch(target.fromNode, target.toNode)
    } else {
      const found = this.resolveNode(op.id)
      if (typeof found === 'object') return found.error
      this.layout.update(found, apply)
      this.touch(found)
    }
    this.counts.colors++
    return undefined
  }

  private rename(op: Extract<EditOp, { op: 'rename' }>): string | undefined {
    const found = this.resolveNode(op.id)
    if (typeof found === 'object') return found.error
    const node = this.layout.node(found)!
    if (node.type !== 'group') return `${describe(node)}は枠ではありません`
    const label = op.label.trim() === '' ? undefined : op.label
    this.layout.update(found, (each) => {
      if (each.type !== 'group') return
      if (label === undefined) delete each.label
      else each.label = label
    })
    this.touch(found)
    this.counts.renames++
    return undefined
  }

  /** 枠の並べ方の値を変え、すぐ値どおりに並べ直す。書かなかった項目は、並べる値のある枠なら今の値、
   * ない枠なら adopt で付く値（今の向き・間隔・余白から決める）にする。自由な置き方の値なら、今あるものを動かさない */
  private setLayout(op: Extract<EditOp, { op: 'layout' }>): string | undefined {
    const found = this.resolveNode(op.id)
    if (typeof found === 'object') return found.error
    const node = this.layout.node(found)!
    if (node.type !== 'group') return `${describe(node)}は枠ではありません`
    if (op.flow === 'free') {
      this.layout.applyLayout(found, { flow: 'free' })
    } else {
      const current = this.layout.flowLayoutOf(found)
      const flow = op.flow ?? current?.flow ?? this.layout.flowOf(found)
      if (flow === 'free' || flow === 'empty') {
        return `${describe(node)}は自由な置き方なので、flow（"column"・"row"・"grid"・"stacks"）を書いてください`
      }
      if (op.columns !== undefined && !hasColumns(flow)) {
        return `${describe(node)}は格子でも列ごとに積むでもないので、columns は書けません（格子にするときは "flow": "grid"、列ごとに積むときは "flow": "stacks" も書いてください）`
      }
      const columns = !hasColumns(flow)
        ? undefined
        : (op.columns ?? (current?.flow === flow ? layoutColumns(current) : undefined))
      if (hasColumns(flow) && columns === undefined) {
        const flowName = flow === 'grid' ? '格子' : '列ごとに積む並べ方'
        return `${describe(node)}を${flowName}にするときは、列の数（columns）を書いてください`
      }
      // 枠の大きさが変わると、入っている枠の中身が変わる。文を変えたときと同じく、今の並びから値を付けておく
      this.layout.adopt(this.layout.parentOf(found))
      const spacing = current ?? this.layout.inferredSpacing(found)
      const stretch = op.stretch ?? current?.stretch === true
      this.layout.applyLayout(found, {
        flow,
        ...(columns === undefined ? {} : { columns }),
        gap: op.gap ?? spacing.gap,
        padding: op.padding ?? spacing.padding,
        ...(stretch ? { stretch: true } : {})
      })
    }
    this.direct.add(found)
    this.touch(found)
    return undefined
  }

  /** カードの幅（高さは新しい幅で中身を測り直す）か、並べる値のない枠の幅・高さを変える。
   * 入っている枠の中身の大きさが変わるので、文を変えたときと同じく、入っている枠に値を付ける */
  private resize(op: Extract<EditOp, { op: 'resize' }>): string | undefined {
    const found = this.resolveNode(op.id)
    if (typeof found === 'object') return found.error
    const node = this.layout.node(found)!
    let size: { width?: number; height?: number }
    if (node.type === 'text') {
      if (op.height !== undefined || op.width === undefined) {
        return `${describe(node)}の高さは中身で決まるので、width だけを書いてください`
      }
      if (op.width < MIN_RESIZED_CARD_WIDTH) {
        return `カードの幅は ${MIN_RESIZED_CARD_WIDTH} 以上にしてください`
      }
      const measured = this.options.heightOf(node.text, op.width)
      if (measured === undefined) return `カードの高さを測れていません：${firstLine(node.text)}`
      size = {
        width: op.width,
        height: clampHeight(measured, Math.max(MAX_CARD_HEIGHT, node.height))
      }
    } else {
      const layout = this.layout.flowLayoutOf(found)
      if (layout !== undefined) {
        return `${describe(node)}は並べ方の値（${describeLayout(layout)}）があり、大きさは中身で決まるので変えられません。間隔・余白・向きは layout で変えてください`
      }
      const error = this.checkFrameSize(found, op)
      if (error !== undefined) return error
      size = { width: op.width, height: op.height }
    }
    this.layout.adopt(this.layout.parentOf(found))
    this.layout.resize(found, size)
    this.direct.add(found)
    this.touch(found)
    this.counts.resized++
    return undefined
  }

  /** 枠を縮める大きさが、下限と中身を切らない大きさ（中身と縁の間に RESIZE_INNER_MARGIN）を守るか。守らなければ、わけを返す。
   * 今の大きさより大きくするのは、いつでもよい */
  private checkFrameSize(
    frameId: string,
    size: { width?: number; height?: number }
  ): string | undefined {
    const frame = this.layout.node(frameId)!
    const extent = this.layout.contentExtent(frameId)
    for (const [key, name] of [
      ['width', 'width'],
      ['height', 'height']
    ] as const) {
      const value = size[key]
      if (value === undefined || value >= frame[key]) continue
      const inner = extent === undefined ? 0 : extent[key] + RESIZE_INNER_MARGIN
      const least = Math.max(MIN_RESIZED_FRAME[key], Math.min(inner, frame[key]))
      if (value < least) {
        const reason = least === MIN_RESIZED_FRAME[key] ? '' : '中身がはみ出すので、'
        return `${describe(frame)}の${reason}${name} は ${least} 以上にしてください`
      }
    }
    return undefined
  }

  /** 同じ自由な置き方の所にじかに入っているものを、アプリの揃えるボタンと同じ決まりで揃える（中身ごと動かす）。
   * 揃えると、前は重なっていなかったものどうしが重なるなら止める */
  private alignItems(op: Extract<EditOp, { op: 'align' }>): string | undefined {
    const ids: string[] = []
    for (const item of op.items) {
      const found = this.resolveNode(item)
      if (typeof found === 'object') return found.error
      if (ids.includes(found))
        return `${describe(this.layout.node(found)!)}が items に 2 回あります`
      ids.push(found)
    }
    const container = this.layout.parentOf(ids[0])
    const outsider = ids.find((id) => this.layout.parentOf(id) !== container)
    if (outsider !== undefined) {
      return `items は同じ所にじかに入っているものにしてください（${describe(this.layout.node(ids[0])!)}は${this.placeName(container)}、${describe(this.layout.node(outsider)!)}は${this.placeName(this.layout.parentOf(outsider))}に入っています）`
    }
    const flow = this.layout.flowOf(container)
    if (flow !== 'free') {
      const flowName = {
        column: '縦 1 列',
        row: '横 1 行',
        grid: '格子',
        stacks: '列ごとに積む並べ方',
        empty: '空'
      }[flow]
      return `${this.placeName(container)}は${flowName}なので、align は使えません。align は自由な置き方の所で使います（並びをそろえるときは layout）`
    }
    const moved = alignNodes(
      ids.map((id) => {
        const node = this.layout.node(id)!
        const { x, y, width, height } = node
        return { id, x, y, width, height, frame: node.type === 'group' }
      }),
      [],
      op.to
    )
    const before = (id: string): Geometry => {
      const { x, y, width, height } = this.layout.node(id)!
      return { x, y, width, height }
    }
    const after = (id: string): Geometry => ({ ...before(id), ...moved.get(id) })
    for (const id of moved.keys()) {
      for (const other of this.layout.children(container)) {
        if (other === id || (moved.has(other) && other < id)) continue
        if (boxesOverlap(after(id), after(other)) && !boxesOverlap(before(id), before(other))) {
          return `揃えると${describe(this.layout.node(id)!)}と${describe(this.layout.node(other)!)}が重なるので、揃えません`
        }
      }
    }
    for (const [id, to] of moved) {
      this.layout.moveTo(id, to.x, to.y)
      for (const each of [id, ...this.layout.descendants(id)]) this.direct.add(each)
    }
    this.touch(...ids)
    this.counts.aligned += moved.size
    return undefined
  }

  private addLine(op: Extract<EditOp, { op: 'line' }>): string | undefined {
    const from = this.resolveNode(op.from)
    if (typeof from === 'object') return from.error
    const to = this.resolveNode(op.to)
    if (typeof to === 'object') return to.error
    const keyError = this.checkKey(op.key)
    if (keyError !== undefined) return keyError
    const id = this.createdId()
    const ends = lineEnds(op.arrow)
    const label = op.label?.trim() === '' ? undefined : op.label
    this.lines.set(id, {
      id,
      fromNode: from,
      toNode: to,
      ...ends,
      ...(label === undefined ? {} : { label }),
      ...(op.color === undefined ? {} : { color: op.color })
    })
    this.register(op.key, id)
    this.touch(from, to)
    const name = (nodeId: string): string => describe(this.layout.node(nodeId)!)
    this.created.push({
      id,
      kind: 'line',
      ...(op.key === undefined ? {} : { key: op.key }),
      name: `${name(from)} → ${name(to)}`
    })
    return undefined
  }

  /** 入れ物：in に書いた枠（名前か id）。in を省いて相手を書いたら、相手の入っている所。どちらもなければ盤面の一番上 */
  private container(
    ref: string | undefined,
    position: Position
  ): { id: ContainerId } | { error: string } {
    if (ref === undefined) {
      if ('at' in position) return { id: undefined }
      const other = this.resolveNode(position.ref)
      if (typeof other === 'object') return other
      return { id: this.layout.parentOf(other) }
    }
    const found = this.resolveNode(ref)
    if (typeof found === 'object') return found
    const node = this.layout.node(found)!
    if (node.type !== 'group') return { error: `${describe(node)}は枠ではありません` }
    return { id: found }
  }

  /** 位置を、入れ物の並び方に合わせて読み替える。並び（縦 1 列・横 1 行）なら at・after・before に、
   * 自由な置き方なら at か上下左右にする。並びの向きに合わない上下左右なら、入れ物の中身が相手だけのときは
   * その向きの並びに、ほかにもあるときは自由な置き方に変える。列ごとに積むなら、どの位置もそのまま（spotFor で読む）。
   * moving は入れ直すもの（中身として数えない） */
  private arrange(
    container: ContainerId,
    position: Position,
    moving: readonly string[]
  ): Position | string {
    if ('at' in position) return position
    const ref = this.resolveNode(position.ref)
    if (typeof ref === 'object') return ref.error
    const refName = describe(this.layout.node(ref)!)
    if (moving.includes(ref)) return `${refName}は入れるものなので、位置の相手にはできません`
    if (this.layout.parentOf(ref) !== container) {
      return `${refName}は${this.placeName(container)}にじかに入っていません`
    }
    const flow = this.layout.flowOf(container)
    const { side } = position
    if (side === 'after' || side === 'before') {
      if (flow !== 'free') return { side, ref }
      return `${this.placeName(container)}は自由な置き方なので、after・before は使えません。above・below・leftOf・rightOf か at を使ってください`
    }
    if (flow === 'free' || flow === 'stacks') return { side, ref }
    const vertical = side === 'above' || side === 'below'
    const inOrder: Position = {
      side: side === 'above' || side === 'leftOf' ? 'before' : 'after',
      ref
    }
    // 格子では左・右は並びの前・後。上・下に入れても、後ろが 1 つずつ送られて相手の上や下には来ないので止める
    if (flow === 'grid') {
      if (!vertical) return inOrder
      return `${this.placeName(container)}は格子なので、${side} では置けません。after・before・leftOf・rightOf か at を使ってください（格子では入れた所から後ろが 1 つずつ送られ、相手の上や下には来ないため）`
    }
    if (vertical === (flow === 'column')) return inOrder
    const others = this.layout.children(container).filter((each) => !moving.includes(each))
    if (others.length === 1) {
      this.layout.setFlow(container, vertical ? 'column' : 'row')
      return inOrder
    }
    // 並べ方の値は Claude か人が決めたものなので、黙って自由な置き方にしない
    if (this.layout.layoutOf(container) !== undefined) {
      const flowName = flow === 'column' ? '縦 1 列' : '横 1 行'
      const inside = flow === 'column' ? 'above・below' : 'leftOf・rightOf'
      return `${this.placeName(container)}は${flowName}の並べ方（layout）があるので、${side} では置けません。並びの中なら ${inside}・after・before を使ってください`
    }
    this.layout.setFlow(container, 'free')
    return { side, ref }
  }

  /** 並びの入れ物の中の、入れる所。列ごとに積む枠なら列と番号（spotFor）、ほかは並びの何番目か（indexFor） */
  private whereFor(container: ContainerId, position: Position): number | StackSpot | string {
    if (container !== undefined && this.layout.flowLayoutOf(container)?.flow === 'stacks') {
      return this.spotFor(container, position)
    }
    return this.indexFor(container, position)
  }

  /** 並びの入れ物で、previous のすぐ後に入れる所（列ごとに積む枠なら、同じ列の下） */
  private nextAfter(container: ContainerId, previous: string): number | StackSpot {
    const place = this.layout.stackPlace(previous)
    if (place !== undefined) return { column: place.column, index: place.index + 1 }
    return this.layout.children(container).indexOf(previous) + 1
  }

  /** 列ごとに積む枠の中の、入れる所。above・before は相手と同じ列の相手の上、below・after は下。
   * leftOf・rightOf は隣の列の、相手と同じくらいの高さ（真ん中が相手の真ん中より上にあるものの後ろ）。
   * 隣に空でない列がなければ新しい列を作る（空の列がなければ、列の数を 1 つ増やす）。
   * 先頭・末尾は並びの順の先頭・末尾（末尾は空でない一番右の列の下） */
  private spotFor(container: string, position: Position): number | StackSpot | string {
    if ('at' in position) {
      return position.at === 'start' ? 0 : this.layout.children(container).length
    }
    const found = this.resolveNode(position.ref)
    if (typeof found === 'object') return found.error
    const place = this.layout.stackPlace(found)
    if (place === undefined || this.layout.parentOf(found) !== container) {
      return `${describe(this.layout.node(found)!)}は${this.placeName(container)}にじかに入っていません`
    }
    const { side } = position
    if (side === 'above' || side === 'before') return place
    if (side === 'below' || side === 'after')
      return { column: place.column, index: place.index + 1 }
    const filled = this.layout.stackColumns(container).filter((ids) => ids.length > 0)
    const target = side === 'leftOf' ? place.column - 1 : place.column + 1
    if (target < 0 || target >= filled.length) {
      const layout = this.layout.flowLayoutOf(container)!
      if (filled.length >= layoutColumns(layout)) {
        this.layout.applyLayout(container, { ...layout, columns: layoutColumns(layout) + 1 })
      }
      return { column: Math.max(target, 0), index: 0, fresh: true }
    }
    const middle = (id: string): number => {
      const node = this.layout.node(id)!
      return node.y + node.height / 2
    }
    const index = filled[target].filter((id) => middle(id) < middle(found)).length
    return { column: target, index }
  }

  /** 並び（縦 1 列・横 1 行）の入れ物の中の、入れる位置（並びの何番目か） */
  private indexFor(container: ContainerId, position: Position): number | string {
    const list = this.layout.children(container)
    if ('at' in position) return position.at === 'start' ? 0 : list.length
    const found = this.resolveNode(position.ref)
    if (typeof found === 'object') return found.error
    const index = list.indexOf(found)
    if (index < 0) {
      return `${describe(this.layout.node(found)!)}は${this.placeName(container)}にじかに入っていません`
    }
    return position.side === 'after' || position.side === 'below' || position.side === 'rightOf'
      ? index + 1
      : index
  }

  /** 入れ物を、わけの文に出す名前にする */
  private placeName(container: ContainerId): string {
    return container === undefined ? '盤面の一番上' : describe(this.layout.node(container)!)
  }

  /** ノードを、仮の名前・id・枠の名前の順で探す */
  private resolveNode(ref: string): string | { error: string } {
    const keyed = this.keys.get(ref)
    if (keyed !== undefined) {
      return this.layout.node(keyed) !== undefined
        ? keyed
        : { error: `「${ref}」は、前の操作で消したか、ノードではありません` }
    }
    if (this.layout.node(ref) !== undefined) return ref
    if (this.unplaced.has(ref)) {
      return { error: `「${ref}」はまだ置かれていません（アプリで開くと置かれます）` }
    }
    const frames = this.layout
      .allNodes()
      .filter((node): node is Frame => node.type === 'group' && node.label === ref)
    if (frames.length === 1) return frames[0].id
    if (frames.length > 1) {
      return {
        error: `「${ref}」という名前の枠が ${frames.length} つあります。id で選んでください：${frames.map((f) => f.id).join('、')}`
      }
    }
    return { error: `「${ref}」が見つかりません` }
  }

  /** 線を、仮の名前か id で探す。線でなければ undefined */
  private resolveLine(ref: string): string | undefined {
    const id = this.keys.get(ref) ?? ref
    return this.lines.has(id) ? id : undefined
  }

  private checkKey(key: string | undefined): string | undefined {
    if (key === undefined) return undefined
    if (this.keys.has(key)) return `key「${key}」はもう使っています`
    if (this.used.has(key)) return `key「${key}」は今ある id と同じです`
    return undefined
  }

  /** 触ったノードとして覚える（盤面の一番上は覚えない） */
  private touch(...ids: (string | undefined)[]): void {
    for (const id of ids) if (id !== undefined) this.touched.add(id)
  }

  private register(key: string | undefined, id: string): void {
    if (key !== undefined) this.keys.set(key, id)
  }

  private createdId(): string {
    const id = this.newId(this.used)
    this.used.add(id)
    return id
  }

  private isCreated(id: string): boolean {
    return this.created.some((item) => item.id === id)
  }

  /** 当て終えた盤面と、始めの盤面を比べて、ファイルへの編集の並びを作る */
  finish(): EditPlan {
    const edits: BoardEdit[] = []
    const changed = new Set<string>()
    const originalLines = new Map(this.board.edges.map((line) => [line.id, line]))

    // 消す（ノードを消す編集は、つながる線も消す）
    for (const id of this.removedNodes) edits.push({ type: 'remove-node', id })
    for (const id of this.removedLines) edits.push({ type: 'remove-line', id })

    // 足す（作った順。後の操作で消したものは足さない）。枠は今ある枠のすぐ後、カードは末尾に入る
    for (const item of this.created) {
      const node = this.layout.node(item.id)
      if (node === undefined) continue
      const geometry = { x: node.x, y: node.y, width: node.width, height: node.height }
      edits.push(
        node.type === 'group'
          ? {
              type: 'add-frame',
              id: node.id,
              label: node.label ?? '',
              ...geometry,
              ...(node.layout === undefined ? {} : { layout: node.layout })
            }
          : { type: 'add-card', id: node.id, text: node.text, ...geometry }
      )
      if (node.color !== undefined) {
        edits.push({ type: 'set-node-color', id: node.id, color: node.color })
      }
      changed.add(node.id)
    }

    // 今あるノードの、位置・大きさ・中身の変化
    for (const before of this.board.nodes) {
      const after = this.layout.node(before.id)
      if (after === undefined || this.removedNodes.has(before.id)) continue
      let contentChanged = false
      const moved =
        after.x !== before.x ||
        after.y !== before.y ||
        after.width !== before.width ||
        after.height !== before.height
      if (moved) {
        const { x, y, width, height } = after
        edits.push({ type: 'set-geometry', id: before.id, x, y, width, height })
        if (!this.direct.has(before.id)) this.counts.reflowed++
      }
      if (before.type === 'text' && after.type === 'text' && after.text !== before.text) {
        edits.push({ type: 'set-text', id: before.id, text: after.text })
        contentChanged = true
      }
      if (before.type === 'group' && after.type === 'group' && after.label !== before.label) {
        edits.push({ type: 'set-frame-label', id: before.id, label: after.label ?? '' })
        contentChanged = true
      }
      if (
        before.type === 'group' &&
        after.type === 'group' &&
        !sameJson(after.layout, before.layout)
      ) {
        edits.push({ type: 'set-frame-layout', id: before.id, layout: after.layout ?? null })
        contentChanged = true
      }
      if (after.color !== before.color) {
        edits.push({ type: 'set-node-color', id: before.id, color: after.color ?? null })
        contentChanged = true
      }
      if (moved || contentChanged) changed.add(before.id)
    }

    // 別の枠へ移した枠は、入れた先の枠の下に隠れないよう、中の枠ごと枠の中で一番上へ（外の枠から順に）
    const depth = (id: string): number => {
      let count = 0
      for (let parent = this.layout.parentOf(id); parent !== undefined; count++) {
        parent = this.layout.parentOf(parent)
      }
      return count
    }
    const original = new Set(this.board.nodes.map((node) => node.id))
    for (const id of [...this.movedFrames].sort((a, b) => depth(a) - depth(b))) {
      if (this.layout.node(id) === undefined || !original.has(id)) continue
      const frames = [id, ...this.layout.descendants(id)].filter(
        (each) => original.has(each) && this.layout.node(each)?.type === 'group'
      )
      edits.push({ type: 'move-nodes', ids: frames, to: 'front' })
    }

    // 線：作った線を足し、今ある線の色を変える
    for (const item of this.created) {
      const line = item.kind === 'line' ? this.lines.get(item.id) : undefined
      if (line === undefined) continue
      edits.push({ type: 'add-line', id: line.id, fromNode: line.fromNode, toNode: line.toNode })
      if (line.fromEnd !== 'none' || line.toEnd !== 'arrow') {
        edits.push({ type: 'set-line-ends', id: line.id, fromEnd: line.fromEnd, toEnd: line.toEnd })
      }
      if (line.label !== undefined) {
        edits.push({ type: 'set-line-label', id: line.id, label: line.label })
      }
      if (line.color !== undefined) {
        edits.push({ type: 'set-line-color', id: line.id, color: line.color })
      }
    }
    for (const [id, line] of this.lines) {
      const before = originalLines.get(id)
      if (before !== undefined && before.color !== line.color) {
        edits.push({ type: 'set-line-color', id, color: line.color ?? null })
      }
    }

    return {
      edits,
      created: this.created.filter((item) =>
        item.kind === 'line' ? this.lines.has(item.id) : this.layout.node(item.id) !== undefined
      ),
      counts: this.counts,
      changed,
      touched: new Set([...this.touched].filter((id) => this.layout.node(id) !== undefined))
    }
  }
}

/** 入れるもの：今あるものの id か、新しく作ったカード（まだどこにも入れていない） */
interface Taken {
  id: string
  card?: Card
}

/** 自由な置き方の入れ物に ids を入れるときの、置く順と置く所。書いた順に、at・above・below なら上から下へ、
 * leftOf・rightOf なら左から右へ並ぶようにする（上か左に置くときは、最後のものから順に、相手の手前へ置いていく） */
function freeSpots(ids: readonly string[], position: Position): [string, FreeSpot][] {
  if ('at' in position && position.at === 'end') return ids.map((id) => [id, { side: 'end' }])
  const reversed = [...ids].reverse()
  if ('at' in position) {
    return reversed.map((id, index) => [
      id,
      index === 0 ? { side: 'top' } : { side: 'above', ref: reversed[index - 1] }
    ])
  }
  const side = position.side
  if (side === 'after' || side === 'before')
    throw new Error('自由な置き方の所では after・before を使わない')
  if (side === 'below' || side === 'rightOf') {
    return ids.map((id, index) => [id, { side, ref: index === 0 ? position.ref : ids[index - 1] }])
  }
  return reversed.map((id, index) => [
    id,
    { side, ref: index === 0 ? position.ref : reversed[index - 1] }
  ])
}

/** 測った中身の高さを、下限と max の間に収めて整数にする */
function clampHeight(measured: number, max: number): number {
  return Math.min(Math.max(Math.round(measured), MIN_CARD_HEIGHT), max)
}

/** was（outline で見た 1 行目）が、カードの今の 1 行目と合うか。合わなければ、わけを返す */
function checkWas(card: Card, was: string): string | undefined {
  const expected = was.trim()
  if (firstLine(card.text, Infinity) === expected || firstLine(card.text) === expected) {
    return undefined
  }
  return `カード ${card.id} の 1 行目は「${firstLine(card.text)}」で、was の「${expected}」と違います（読んだ後に直された可能性があります。outline で読み直してください）`
}

function lineEnds(arrow: LineArrow): { fromEnd: LineEnd; toEnd: LineEnd } {
  return {
    fromEnd: arrow === 'from' || arrow === 'both' ? 'arrow' : 'none',
    toEnd: arrow === 'to' || arrow === 'both' ? 'arrow' : 'none'
  }
}

function frameName(label: string | undefined): string {
  return label === undefined ? '枠（名前なし）' : `枠「${label}」`
}

/** ノードを、わけの文に出す名前にする */
function describe(node: BoardNode): string {
  return node.type === 'group'
    ? `${frameName(node.label)}（${node.id}）`
    : `カード ${node.id}（${firstLine(node.text)}）`
}
