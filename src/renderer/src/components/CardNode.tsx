import type { Node, NodeProps } from '@xyflow/react'

export type CardFlowNode = Node<{ text: string }, 'card'>

// キャンバスの上のカード。今は中身の Markdown を文字のまま出す
function CardNode({ data }: NodeProps<CardFlowNode>): React.JSX.Element {
  return (
    <div className="h-full w-full overflow-hidden rounded-lg border bg-background p-3 text-sm whitespace-pre-wrap shadow-sm">
      {data.text}
    </div>
  )
}

export default CardNode
