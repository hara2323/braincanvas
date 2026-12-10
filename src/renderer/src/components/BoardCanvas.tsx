import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/style.css'

// 右のキャンバス。今は空で、動かす・拡大縮小だけができる
function BoardCanvas(): React.JSX.Element {
  return (
    <ReactFlow nodes={[]} edges={[]} forceColorMode="light">
      <Background />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}

export default BoardCanvas
