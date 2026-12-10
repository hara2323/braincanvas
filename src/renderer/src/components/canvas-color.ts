import type { CanvasColor } from '../../../board/board-model'

// JSON Canvas のプリセット色は、具体的な色をアプリが決める。Tailwind の 500 番の色に合わせる
const PRESETS: Record<string, string> = {
  '1': '#ef4444', // 赤
  '2': '#f97316', // 橙
  '3': '#eab308', // 黄
  '4': '#22c55e', // 緑
  '5': '#06b6d4', // 水色
  '6': '#a855f7' // 紫
}

/** 盤面の色を CSS の色にする。色がなければ undefined */
export function toCssColor(color: CanvasColor | undefined): string | undefined {
  if (color === undefined) return undefined
  return PRESETS[color] ?? color
}

/** 面を塗るための薄い色（白に少しだけ混ぜる） */
export function toTint(cssColor: string, percent: number): string {
  return `color-mix(in oklab, ${cssColor} ${percent}%, white)`
}
