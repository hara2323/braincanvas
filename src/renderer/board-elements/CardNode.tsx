import { createContext, useContext } from 'react'
import type { MissingGeometry } from '../../board/board-model'
import { NodeResizer, type Node, type NodeProps } from '@xyflow/react'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import CardEditor from '../card-editor/CardEditor'
import MermaidDiagram from './MermaidDiagram'
import SideHandles from './SideHandles'
import { CardEditingContext } from './card-editing'
import { toCssColor, toTint } from './canvas-color'
import { SaveGeometryContext } from './geometry-save'
import { toggleTask } from './task-toggle'

/** カード。color は盤面の色（プリセットか "#RRGGBB"）。
 * missing はファイルに書いていなかった位置と大きさ（アプリが決めて書き戻すまでの印）。
 * frame はファイルに書いてあった `"frame"`（入れる枠の id。アプリがその枠の中に置いて消すまでの印） */
export type CardFlowNode = Node<
  { text: string; color?: string; missing?: MissingGeometry; frame?: string },
  'card'
>

// 標準の Markdown に加えて、GitHub 式（表・打ち消し線・チェックリスト・URL の自動リンク）を読む。
// 生の HTML は文字のまま出す（react-markdown の既定。rehype-raw は使わない）
const remarkPlugins = [remarkGfm]

// チェックを切り替える（項目の始まりの位置を渡す）。カードが Markdown の表示に渡す
const TaskToggleContext = createContext<(itemOffset: number) => void>(() => undefined)
// いま描いているリストの項目が、カードの中身の何文字目から始まるか
const TaskItemContext = createContext<number | undefined>(undefined)

// チェックリストのチェック欄。押すとカードの中身の [ ] と [x] を入れ替える。
// 押してもフォーカスを移さない（⌘Z や Delete を盤面に効かせたままにする）。
// ただし、別のカードなどを書いている途中なら、その欄から外して書き終える（ほかの所を押したときと同じ。
// 書き終えないと、足したばかりのカードの書いたものと足したことが 1 回分の操作にならない）。
// ダブルクリックしてもカードを書き始めない
function TaskCheckbox({ checked }: { checked: boolean }): React.JSX.Element {
  const toggle = useContext(TaskToggleContext)
  const itemOffset = useContext(TaskItemContext)
  return (
    <input
      type="checkbox"
      checked={checked}
      className="nodrag cursor-pointer"
      onMouseDown={(event) => {
        event.preventDefault()
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={() => {
        if (itemOffset !== undefined) toggle(itemOffset)
      }}
    />
  )
}

const components: Components = {
  // リストの項目ごとに、中身の何文字目から始まるかを中のチェック欄に渡す
  li: ({ node, ...props }) => (
    <TaskItemContext.Provider value={node?.position?.start.offset}>
      <li {...props} />
    </TaskItemContext.Provider>
  ),
  // チェックリストのチェック欄は押せるようにする（GitHub 式の Markdown の既定では押せない）。
  // Markdown から出る input はチェック欄だけ（生の HTML は文字のまま出す）
  input: ({ checked }) => <TaskCheckbox checked={Boolean(checked)} />,
  // http と https のリンクだけ押せるようにし、新しい窓として開く（中核が外のブラウザに渡す）。
  // 相対パスや消された URL はアプリの画面を指してしまうので、ただの文字にする
  a: ({ href, title, children }) =>
    isWebUrl(href) ? (
      <a href={href} title={title} target="_blank" rel="noreferrer">
        {children}
      </a>
    ) : (
      <span title={title}>{children}</span>
    ),
  // 言語が mermaid のコードブロックは図にする。ほかのコードブロックはそのまま出す
  pre: ({ node, children }) => {
    const source = mermaidSource(node)
    return source === null ? <pre>{children}</pre> : <MermaidDiagram source={source} />
  }
}

/** ```mermaid のコードブロックなら中身の文字を返す。違えば null */
function mermaidSource(node: ExtraProps['node']): string | null {
  const code = node?.children[0]
  if (code?.type !== 'element' || code.tagName !== 'code') return null
  const className = code.properties.className
  if (!Array.isArray(className) || !className.includes('language-mermaid')) return null
  return code.children.map((child) => (child.type === 'text' ? child.value : '')).join('')
}

/** 外のブラウザで開ける URL（http と https）か。相対パスや空は false */
function isWebUrl(href: string | undefined): boolean {
  if (href === undefined) return false
  try {
    const { protocol } = new URL(href)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

// キャンバスの上のカード。中身の Markdown を整えて出す。色があれば縁をその色にし、面を薄く塗る。
// 選んでいる間は、縁をつまんで大きさを変えられる。書いている間は、Markdown を書く欄に替わる
function CardNode({ id, data, selected }: NodeProps<CardFlowNode>): React.JSX.Element {
  const geometry = useContext(SaveGeometryContext)
  const editing = useContext(CardEditingContext)
  const color = toCssColor(data.color)
  const colorStyle =
    color === undefined ? undefined : { borderColor: color, backgroundColor: toTint(color, 10) }
  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={120}
        minHeight={60}
        onResizeStart={geometry.start}
        onResizeEnd={(_event, params) => geometry.save(id, params)}
      />
      <div
        className="card-markdown h-full w-full overflow-hidden rounded-lg border bg-background p-3 text-sm shadow-sm"
        style={colorStyle}
      >
        {editing.editingId === id ? (
          <CardEditor
            text={data.text}
            onFinish={(text) => editing.finish(id, text === data.text ? null : text)}
          />
        ) : (
          // チェックの切り替えは、書き終えたときと同じに保存する（⌘Z 1 回で戻る）
          <TaskToggleContext.Provider
            value={(itemOffset) => {
              const text = toggleTask(data.text, itemOffset)
              if (text !== null) editing.finish(id, text)
            }}
          >
            <Markdown remarkPlugins={remarkPlugins} components={components}>
              {data.text}
            </Markdown>
          </TaskToggleContext.Provider>
        )}
      </div>
      {/* 中身ははみ出しを切るので、線の口はカードの箱の外に置く */}
      <SideHandles />
    </>
  )
}

export default CardNode
