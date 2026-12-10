import { useContext } from 'react'
import { NodeResizer, type Node, type NodeProps } from '@xyflow/react'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import MermaidDiagram from './MermaidDiagram'
import SideHandles from './SideHandles'
import { toTint } from './canvas-color'
import { SaveGeometryContext } from './geometry-save'

export type CardFlowNode = Node<{ text: string; color?: string }, 'card'>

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

// キャンバスの上のカード。中身の Markdown を整えて出す。色があれば縁をその色にし、面を薄く塗る。
// 選んでいる間は、縁をつまんで大きさを変えられる
function CardNode({ id, data, selected }: NodeProps<CardFlowNode>): React.JSX.Element {
  const saveGeometry = useContext(SaveGeometryContext)
  const colorStyle =
    data.color === undefined
      ? undefined
      : { borderColor: data.color, backgroundColor: toTint(data.color, 10) }
  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={120}
        minHeight={60}
        onResizeEnd={(_event, geometry) => saveGeometry(id, geometry)}
      />
      <div
        className="card-markdown h-full w-full overflow-hidden rounded-lg border bg-background p-3 text-sm shadow-sm"
        style={colorStyle}
      >
        <Markdown remarkPlugins={remarkPlugins} components={components}>
          {data.text}
        </Markdown>
      </div>
      {/* 中身ははみ出しを切るので、線の口はカードの箱の外に置く */}
      <SideHandles />
    </>
  )
}

export default CardNode
