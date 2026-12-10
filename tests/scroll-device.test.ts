import { describe, expect, it } from 'vitest'
import { isMouseWheel } from '../src/renderer/src/components/scroll-device'

// この Mac（Electron 44）で実際に届いた値
describe('isMouseWheel', () => {
  it('マウスのホイール（量が小数、wheelDelta が 120 の倍数）はマウス', () => {
    expect(
      isMouseWheel({ deltaX: 0, deltaY: -4.000244140625, wheelDeltaX: 0, wheelDeltaY: 120 })
    ).toBe(true)
    expect(
      isMouseWheel({ deltaX: 0, deltaY: 314.6173095703125, wheelDeltaX: 0, wheelDeltaY: -840 })
    ).toBe(true)
  })

  it('トラックパッド（wheelDelta が量のちょうど -3 倍）はマウスではない', () => {
    expect(isMouseWheel({ deltaX: 1, deltaY: -15, wheelDeltaX: -3, wheelDeltaY: 45 })).toBe(false)
    // wheelDelta が 120 の倍数になっても、-3 倍ならトラックパッド
    expect(isMouseWheel({ deltaX: -9, deltaY: 40, wheelDeltaX: 27, wheelDeltaY: -120 })).toBe(false)
    expect(isMouseWheel({ deltaX: 0, deltaY: 0, wheelDeltaX: 0, wheelDeltaY: 0 })).toBe(false)
  })

  it('wheelDelta がなければ（Chromium 以外）マウスとは見なさない', () => {
    expect(isMouseWheel({ deltaX: 0, deltaY: -4 })).toBe(false)
  })
})
