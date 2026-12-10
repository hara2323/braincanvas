import { useCallback, useEffect, useRef, useState } from 'react'

// 外から変わったものを光らせておく長さ（ms）。消えるときの 1 秒の変化は CSS（main.css）で付ける
const GLOW_MS = 2000

interface ChangeGlow {
  /** 今光らせているノードと線の id */
  glowing: ReadonlySet<string>
  /** ids を光らせる。光っている間にまた呼ばれたら、そこからもう一度 GLOW_MS 光らせる */
  glow: (ids: ReadonlySet<string>) => void
}

/** 外から（Claude などが）変えたカード・枠・線を、しばらく光らせる（残る印ではない） */
export function useChangeGlow(): ChangeGlow {
  const [glowing, setGlowing] = useState<ReadonlySet<string>>(new Set())
  // id ごとの、光らせ終えるタイマー
  const timers = useRef(new Map<string, number>())

  const glow = useCallback((ids: ReadonlySet<string>) => {
    if (ids.size === 0) return
    for (const id of ids) {
      window.clearTimeout(timers.current.get(id))
      const timer = window.setTimeout(() => {
        timers.current.delete(id)
        setGlowing((current) => new Set([...current].filter((glowingId) => glowingId !== id)))
      }, GLOW_MS)
      timers.current.set(id, timer)
    }
    setGlowing((current) => new Set([...current, ...ids]))
  }, [])

  // 盤面を閉じたら、残っているタイマーを止める
  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach((timer) => window.clearTimeout(timer))
  }, [])

  return { glowing, glow }
}
