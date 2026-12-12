// `braincanvas edit` に渡す操作の読み方。JSON の配列、JSON のオブジェクト 1 つ、または 1 行に 1 つの JSON（JSON Lines）で受け取る。
// 知らない操作・知らない項目・型の違う値が 1 つでもあれば、どれも当てずに止める（書き間違いで違う所に書かないように）。
// ノードや線は、id・同じ操作の並びで作ったものの仮の名前（key）・枠の名前で指す（どれを指すかは edit-plan が決める）

import { ALIGN_MODES, canAlign, type AlignMode } from './align-nodes'
import { isCanvasColor, type CanvasColor } from './board-model'

/** 相手との位置。after・before は並びの後か前、above・below・leftOf・rightOf は相手の上・下・左・右 */
export type Side = 'after' | 'before' | 'above' | 'below' | 'leftOf' | 'rightOf'

export const SIDES: readonly Side[] = ['after', 'before', 'above', 'below', 'leftOf', 'rightOf']

/** 入れる場所。並びの先頭か末尾、または今ある中身（ref）との位置 */
export type Position = { at: 'start' | 'end' } | { side: Side; ref: string }

/** 新しく作るカード */
export interface NewCardSpec {
  text: string
  color?: CanvasColor
  key?: string
}

/** 入れるもの：今あるカードか枠（id・仮の名前・枠の名前）か、新しいカード */
export type PutItem = string | NewCardSpec

/** 線の矢印の付き方。to は終わりの端だけ（既定）、from は始まりの端だけ、both は両端、none はなし */
export type LineArrow = 'to' | 'from' | 'both' | 'none'

/** 枠の並べ方の向き。column は縦 1 列、row は横 1 行、grid は格子（columns 個ずつ左から右へ並べて折り返す）、
 * stacks は列ごとに積む（columns 本の列に分け、列ごとに上から積む）、free は自由な置き方（人の置き方を守る） */
export type LayoutOpFlow = 'column' | 'row' | 'grid' | 'stacks' | 'free'

export type EditOp =
  | {
      op: 'frame'
      label?: string
      in?: string
      position: Position
      color?: CanvasColor
      key?: string
    }
  | { op: 'put'; in?: string; items: PutItem[]; position: Position }
  | { op: 'delete'; id: string; was?: string; contents: boolean }
  | { op: 'text'; id: string; was: string; text: string }
  | { op: 'color'; id: string; color: CanvasColor | null }
  | { op: 'rename'; id: string; label: string }
  | {
      op: 'layout'
      id: string
      flow?: LayoutOpFlow
      columns?: number
      gap?: number
      padding?: number
      stretch?: boolean
    }
  | { op: 'resize'; id: string; width?: number; height?: number }
  | { op: 'align'; items: string[]; to: AlignMode }
  | {
      op: 'line'
      from: string
      to: string
      label?: string
      color?: CanvasColor
      arrow: LineArrow
      key?: string
    }

export type ReadOpsResult = { ok: true; ops: EditOp[] } | { ok: false; error: string }

type JsonObject = Record<string, unknown>

/** 操作ごとの、書いてよい項目（at と SIDES は位置） */
export const OP_FIELDS: Record<EditOp['op'], readonly string[]> = {
  frame: ['label', 'in', 'at', ...SIDES, 'color', 'key'],
  put: ['in', 'items', 'at', ...SIDES],
  delete: ['id', 'was', 'contents'],
  text: ['id', 'was', 'text'],
  color: ['id', 'color'],
  rename: ['id', 'label'],
  line: ['from', 'to', 'label', 'color', 'arrow', 'key'],
  layout: ['id', 'flow', 'columns', 'gap', 'padding', 'stretch'],
  resize: ['id', 'width', 'height'],
  align: ['items', 'to']
}

export const ARROWS: readonly string[] = ['to', 'from', 'both', 'none'] satisfies LineArrow[]

export const LAYOUT_FLOWS: readonly string[] = [
  'column',
  'row',
  'grid',
  'stacks',
  'free'
] satisfies LayoutOpFlow[]

/** 操作の並びを読む */
export function readEditOps(source: string): ReadOpsResult {
  const values = readJsonValues(source)
  if (!values.ok) return values
  if (values.items.length === 0) return { ok: false, error: '操作がありません' }
  const ops: EditOp[] = []
  for (const [index, value] of values.items.entries()) {
    const op = readOp(value)
    if (typeof op === 'string') return { ok: false, error: `${index + 1} 番目の操作：${op}` }
    ops.push(op)
  }
  return { ok: true, ops }
}

// JSON が読めないときに添える、よくある間違いの直し方。
// 文の中の改行がそのまま入ると、1 行の JSON が途中で切れる（シェルの echo が \n を改行に変えたときなど）
const JSON_HINT =
  "（文の中の改行は \\n と書きます。echo は \\n を改行に変えることがあるので、<<'EOF' で渡してください）"

/** 中身全体を JSON として読み、配列ならその中身を、オブジェクトならそれ 1 つを操作とする。
 * 全体が JSON でなければ、1 行に 1 つの JSON として読む（空の行は飛ばす） */
function readJsonValues(
  source: string
): { ok: true; items: unknown[] } | { ok: false; error: string } {
  const trimmed = source.trim()
  if (trimmed === '') return { ok: true, items: [] }
  try {
    const whole: unknown = JSON.parse(trimmed)
    return { ok: true, items: Array.isArray(whole) ? whole : [whole] }
  } catch {
    if (trimmed.startsWith('[')) return { ok: false, error: '操作の配列が JSON として読めません' }
  }
  const items: unknown[] = []
  for (const [index, line] of source.split('\n').entries()) {
    if (line.trim() === '') continue
    try {
      items.push(JSON.parse(line))
    } catch {
      return { ok: false, error: `${index + 1} 行目が JSON として読めません${JSON_HINT}` }
    }
  }
  return { ok: true, items }
}

/** 操作 1 つを読む。読めなければ、わけを返す */
function readOp(value: unknown): EditOp | string {
  if (!isObject(value)) return 'オブジェクトではありません'
  const name = value.op
  if (typeof name !== 'string' || !Object.hasOwn(OP_FIELDS, name)) {
    return `op は ${Object.keys(OP_FIELDS).join('・')} のどれかにしてください`
  }
  const opName = name as EditOp['op']
  const unknown = Object.keys(value).filter(
    (key) => key !== 'op' && !OP_FIELDS[opName].includes(key)
  )
  if (unknown.length > 0) return `${opName} には書けない項目があります：${unknown.join('、')}`
  const read = new FieldReader(value)
  const op = buildOp(opName, read)
  return read.error ?? op
}

function buildOp(name: EditOp['op'], read: FieldReader): EditOp {
  switch (name) {
    case 'frame':
      return {
        op: 'frame',
        ...optional('label', read.text('label')),
        ...optional('in', read.name('in')),
        position: read.position(),
        ...optional('color', read.color('color')),
        ...optional('key', read.name('key'))
      }
    case 'put':
      return {
        op: 'put',
        ...optional('in', read.name('in')),
        items: read.items(),
        position: read.position()
      }
    case 'delete':
      return {
        op: 'delete',
        id: read.name('id', true) ?? '',
        ...optional('was', read.text('was')),
        contents: read.flag('contents')
      }
    case 'text':
      return {
        op: 'text',
        id: read.name('id', true) ?? '',
        was: read.text('was', true) ?? '',
        text: read.text('text', true) ?? ''
      }
    case 'color':
      return { op: 'color', id: read.name('id', true) ?? '', color: read.colorOrNull('color') }
    case 'rename':
      return {
        op: 'rename',
        id: read.name('id', true) ?? '',
        label: read.text('label', true) ?? ''
      }
    case 'layout': {
      const flow = read.oneOf<LayoutOpFlow>('flow', LAYOUT_FLOWS)
      const columns = read.count('columns')
      const gap = read.spacing('gap')
      const padding = read.spacing('padding')
      const stretch = read.optionalFlag('stretch')
      if (
        flow === 'free' &&
        [columns, gap, padding, stretch].some((value) => value !== undefined)
      ) {
        read.fail(
          'flow が "free" のときは columns・gap・padding・stretch を書けません（自由な置き方は並べ直さないため）'
        )
      }
      if (columns !== undefined && flow !== undefined && flow !== 'grid' && flow !== 'stacks') {
        read.fail('columns は flow が "grid"（格子）か "stacks"（列ごとに積む）のときだけ書けます')
      }
      return {
        op: 'layout',
        id: read.name('id', true) ?? '',
        ...optional('flow', flow),
        ...optional('columns', columns),
        ...optional('gap', gap),
        ...optional('padding', padding),
        ...optional('stretch', stretch)
      }
    }
    case 'resize': {
      const id = read.name('id', true) ?? ''
      const width = read.spacing('width')
      const height = read.spacing('height')
      if (width === undefined && height === undefined) read.fail('width か height を書いてください')
      return { op: 'resize', id, ...optional('width', width), ...optional('height', height) }
    }
    case 'align': {
      const items = read.names('items')
      const to = read.oneOf<AlignMode>('to', ALIGN_MODES)
      if (to === undefined) read.fail('to がありません')
      else if (!canAlign(to, items.length)) {
        read.fail(
          `${to} で揃えるには、items を ${to.startsWith('distribute') ? 3 : 2} つ以上書いてください`
        )
      }
      return { op: 'align', items, to: to ?? 'left' }
    }
    case 'line':
      return {
        op: 'line',
        from: read.name('from', true) ?? '',
        to: read.name('to', true) ?? '',
        ...optional('label', read.text('label')),
        ...optional('color', read.color('color')),
        arrow: read.arrow(),
        ...optional('key', read.name('key'))
      }
  }
}

/** 操作の項目を読む。最初に見つけた誤りを error に残す（誤りがあれば、読んだ値は使わない） */
class FieldReader {
  error: string | undefined

  constructor(private readonly value: JsonObject) {}

  fail(message: string): undefined {
    this.error ??= message
    return undefined
  }

  /** 文字の項目（空でもよい） */
  text(key: string, required = false): string | undefined {
    const value = this.value[key]
    if (value === undefined) return required ? this.fail(`${key} がありません`) : undefined
    if (typeof value !== 'string') return this.fail(`${key} は文字にしてください`)
    return value
  }

  /** 何かを指す名前（id・仮の名前・枠の名前）。空は受けない */
  name(key: string, required = false): string | undefined {
    const value = this.text(key, required)
    if (value !== undefined && value.trim() === '') return this.fail(`${key} が空です`)
    return value
  }

  color(key: string): CanvasColor | undefined {
    const value = this.value[key]
    if (value === undefined) return undefined
    if (!isCanvasColor(value)) return this.fail(`${key} は "1"〜"6" か "#rrggbb" にしてください`)
    return value
  }

  /** 色の項目（null なら色を消す）。必ず書く */
  colorOrNull(key: string): CanvasColor | null {
    if (!Object.hasOwn(this.value, key)) {
      this.fail(`${key} がありません（色を消すときは null）`)
      return null
    }
    if (this.value[key] === null) return null
    return this.color(key) ?? null
  }

  flag(key: string): boolean {
    const value = this.value[key]
    if (value === undefined) return false
    if (typeof value !== 'boolean') {
      this.fail(`${key} は true か false にしてください`)
      return false
    }
    return value
  }

  /** 何かを指す名前の配列（1 つ以上） */
  names(key: string): string[] {
    const value = this.value[key]
    if (!Array.isArray(value) || value.length === 0) {
      this.fail(`${key} は 1 つ以上の要素の配列にしてください`)
      return []
    }
    return value.map((item, index) => {
      if (typeof item !== 'string' || item.trim() === '') {
        this.fail(`${key} の ${index + 1} 番目は、今あるものを指す文字にしてください`)
        return ''
      }
      return item
    })
  }

  /** values のどれかの文字（省けば undefined） */
  oneOf<T extends string>(key: string, values: readonly string[]): T | undefined {
    const value = this.value[key]
    if (value === undefined) return undefined
    if (typeof value !== 'string' || !values.includes(value)) {
      return this.fail(
        `${key} は ${values.map((each) => `"${each}"`).join('・')} のどれかにしてください`
      )
    }
    return value as T
  }

  /** 0 以上の数（整数に丸める。省けば undefined） */
  spacing(key: string): number | undefined {
    const value = this.value[key]
    if (value === undefined) return undefined
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return this.fail(`${key} は 0 以上の数にしてください`)
    }
    return Math.round(value)
  }

  /** 1 以上の整数（省けば undefined） */
  count(key: string): number | undefined {
    const value = this.value[key]
    if (value === undefined) return undefined
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      return this.fail(`${key} は 1 以上の整数にしてください`)
    }
    return value
  }

  /** true か false（省けば undefined） */
  optionalFlag(key: string): boolean | undefined {
    const value = this.value[key]
    if (value === undefined) return undefined
    if (typeof value !== 'boolean') return this.fail(`${key} は true か false にしてください`)
    return value
  }

  arrow(): LineArrow {
    const value = this.value.arrow
    if (value === undefined) return 'to'
    if (typeof value !== 'string' || !ARROWS.includes(value)) {
      this.fail(`arrow は ${ARROWS.join('・')} のどれかにしてください`)
      return 'to'
    }
    return value as LineArrow
  }

  /** 入れる場所。at か、相手との位置（after・before・above・below・leftOf・rightOf）のどれか 1 つ（なければ末尾） */
  position(): Position {
    const keys = ['at', ...SIDES]
    const given = keys.filter((key) => this.value[key] !== undefined)
    if (given.length > 1) {
      this.fail(`${keys.join('・')} は 1 つだけ書いてください：${given.join('、')}`)
      return { at: 'end' }
    }
    const key = given[0]
    if (key === undefined) return { at: 'end' }
    if (key === 'at') {
      const at = this.value.at
      if (at !== 'start' && at !== 'end') {
        this.fail('at は "start" か "end" にしてください')
        return { at: 'end' }
      }
      return { at }
    }
    return { side: key as Side, ref: this.name(key) ?? '' }
  }

  /** put の items：今あるものを指す名前か、新しいカード（text・color・key） */
  items(): PutItem[] {
    const value = this.value.items
    if (!Array.isArray(value) || value.length === 0) {
      this.fail('items は 1 つ以上の要素の配列にしてください')
      return []
    }
    return value.map((item, index): PutItem => {
      const where = `items の ${index + 1} 番目`
      if (typeof item === 'string') {
        if (item.trim() === '') this.fail(`${where}が空です`)
        return item
      }
      if (!isObject(item)) {
        this.fail(`${where}は、今あるものを指す文字か、新しいカード（{"text": ...}）にしてください`)
        return ''
      }
      const unknown = Object.keys(item).filter((key) => !['text', 'color', 'key'].includes(key))
      if (unknown.length > 0) {
        this.fail(`${where}の新しいカードに書けない項目があります：${unknown.join('、')}`)
      }
      const card = new FieldReader(item)
      const spec: NewCardSpec = {
        text: card.text('text', true) ?? '',
        ...optional('color', card.color('color')),
        ...optional('key', card.name('key'))
      }
      if (card.error !== undefined) this.fail(`${where}：${card.error}`)
      return spec
    })
  }
}

/** 値があるときだけ項目を足す */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
