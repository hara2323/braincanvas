// スクロール（wheel）がマウスのホイールから来たか、トラックパッドから来たかの見分け。
// ブラウザは機器を教えないので、Chromium（Electron の画面）が送る値の形で見分ける

/** 見分けに使う wheel の値。wheelDeltaX・wheelDeltaY は Chromium が付ける古い値 */
export interface WheelValues {
  deltaX: number
  deltaY: number
  wheelDeltaX?: number
  wheelDeltaY?: number
}

/** マウスのホイールからのスクロールか。
 * Mac の Chromium では、トラックパッドの wheelDelta はいつも量（delta）のちょうど -3 倍の整数になる。
 * マウスのホイールでは wheelDelta が 120 の倍数、量が小数になり、この関係にならない */
export function isMouseWheel({ deltaX, deltaY, wheelDeltaX, wheelDeltaY }: WheelValues): boolean {
  if (wheelDeltaX === undefined || wheelDeltaY === undefined) return false
  return !(wheelDeltaX === -3 * deltaX && wheelDeltaY === -3 * deltaY)
}
