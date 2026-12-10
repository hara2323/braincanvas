import { useEffect, useState } from 'react'

type MermaidApi = (typeof import('mermaid'))['default']

/** 図を描いている途中に出す文字の印。描き終えてから大きさを測るのに使う（use-card-placement） */
export const DIAGRAM_PENDING_CLASS = 'diagram-pending'

let mermaidPromise: Promise<MermaidApi> | null = null
let renderCount = 0

/** mermaid は大きいので、図が初めて要るときに読み込む。設定は 1 回だけ行う */
function loadMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      // strict：図の中のクリックで関数を呼ばず、できた SVG 全体を DOMPurify で消毒する
      securityLevel: 'strict',
      // 書き間違いのとき、mermaid がページに自前のエラー図を足さないようにする
      suppressErrorRendering: true,
      theme: 'neutral',
      fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    })
    return mermaid
  })
  return mermaidPromise
}

interface Rendered {
  /** どの中身から描いた結果か。中身が変わったら古い結果は出さない */
  source: string
  /** 描けたら SVG、描けなければ null */
  svg: string | null
}

// カードの中の Mermaid の図
function MermaidDiagram({ source }: { source: string }): React.JSX.Element {
  const [rendered, setRendered] = useState<Rendered | null>(null)

  useEffect(() => {
    let cancelled = false
    const id = `mermaid-diagram-${++renderCount}`
    loadMermaid()
      .then((mermaid) => mermaid.render(id, source))
      .then(({ svg }) => {
        if (!cancelled) setRendered({ source, svg })
      })
      .catch(() => {
        if (!cancelled) setRendered({ source, svg: null })
      })
    return () => {
      cancelled = true
    }
  }, [source])

  if (rendered === null || rendered.source !== source) {
    return (
      <p className={`${DIAGRAM_PENDING_CLASS} text-xs text-muted-foreground`}>図を描いています…</p>
    )
  }
  if (rendered.svg === null) {
    return (
      <div>
        <p className="text-xs text-destructive">図を描けませんでした</p>
        <pre>{source}</pre>
      </div>
    )
  }
  // mermaid が strict で消毒した SVG だけを入れる
  return <div className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: rendered.svg }} />
}

export default MermaidDiagram
