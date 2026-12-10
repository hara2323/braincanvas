import { useContext, useEffect, useRef } from 'react'
import type { MissingGeometry } from '../../board/board-model'
import { NodeResizer, type Node, type NodeProps } from '@xyflow/react'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import MermaidDiagram from './MermaidDiagram'
import SideHandles from './SideHandles'
import { CardEditingContext } from './card-editing'
import { toCssColor, toTint } from './canvas-color'
import { SaveGeometryContext } from './geometry-save'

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

const components: Components = {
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

interface CardEditorProps {
  text: string
  /** 書き終えた（外をクリックしたか Esc）。そのときの中身を渡す */
  onFinish: (text: string) => void
}

// カードの中身を書く欄。Markdown をそのまま書く。
// nodrag・nowheel・nopan で、欄の中の操作がカードの移動や画面の移動にならないようにする
function CardEditor({ text, onFinish }: CardEditorProps): React.JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    // 開いたらすぐ書けるように、最後に入力の位置を置く
    const area = ref.current
    if (area === null) return
    area.focus()
    area.setSelectionRange(area.value.length, area.value.length)
  }, [])
  return (
    <textarea
      ref={ref}
      defaultValue={text}
      aria-label="カードの中身（Markdown）"
      className="nodrag nowheel nopan h-full w-full resize-none bg-transparent font-mono text-[13px] leading-relaxed outline-none"
      onBlur={(event) => onFinish(event.currentTarget.value)}
      onKeyDown={(event) => {
        // 日本語の変換中の Esc は、変換を取り消すのに使う
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) event.currentTarget.blur()
      }}
    />
  )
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
          <Markdown remarkPlugins={remarkPlugins} components={components}>
            {data.text}
          </Markdown>
        )}
      </div>
      {/* 中身ははみ出しを切るので、線の口はカードの箱の外に置く */}
      <SideHandles />
    </>
  )
}

export default CardNode
