import type { CanvasColor } from '../../../board/board-model'

// JSON Canvas のプリセット色は、具体的な色をアプリが決める。Tailwind の 500 番の色に合わせる
export const PRESET_COLORS = [
  { value: '1', name: '赤', css: '#ef4444' },
  { value: '2', name: '橙', css: '#f97316' },
  { value: '3', name: '黄', css: '#eab308' },
  { value: '4', name: '緑', css: '#22c55e' },
  { value: '5', name: '水色', css: '#06b6d4' },
  { value: '6', name: '紫', css: '#a855f7' }
] as const

const PRESETS: Record<string, string> = Object.fromEntries(
  PRESET_COLORS.map(({ value, css }) => [value, css])
)

/** 盤面の色を CSS の色にする。色がなければ undefined */
export function toCssColor(color: CanvasColor | undefined): string | undefined {
  if (color === undefined) return undefined
  return PRESETS[color] ?? color
}

/** 面を塗るための薄い色（白に少しだけ混ぜる） */
export function toTint(cssColor: string, percent: number): string {
  return `color-mix(in oklab, ${cssColor} ${percent}%, white)`
}
