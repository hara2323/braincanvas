import { describe, expect, it } from 'vitest'
import { isMouseWheel, zoomsOnWheel } from '../src/renderer/board-canvas/scroll-device'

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

// WSLg（Electron 44）で実際に届いた userAgent と値。Mac の userAgent は Chromium が固定で送る形
const LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) braincanvas/0.0 Chrome/152.0.7977.169 Electron/44.11.6 Safari/537.36'
const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) braincanvas/0.0 Chrome/152.0.7977.169 Electron/44.11.6 Safari/537.36'

describe('zoomsOnWheel', () => {
  it('Mac では、マウスのホイールで拡大・縮小し、トラックパッドではしない', () => {
    expect(
      zoomsOnWheel({ deltaX: 0, deltaY: -4.000244140625, wheelDeltaX: 0, wheelDeltaY: 120 }, MAC_UA)
    ).toBe(true)
    expect(zoomsOnWheel({ deltaX: 1, deltaY: -15, wheelDeltaX: -3, wheelDeltaY: 45 }, MAC_UA)).toBe(
      false
    )
  })

  it('Linux では、マウスのホイールでもトラックパッドでも拡大・縮小しない', () => {
    // WSLg（X11）のトラックパッドの 2 本指：マウスのホイールと同じ形（120 の倍数、wheelDelta が量の -1 倍）
    expect(
      zoomsOnWheel({ deltaX: 0, deltaY: -120, wheelDeltaX: 0, wheelDeltaY: 120 }, LINUX_UA)
    ).toBe(false)
    expect(
      zoomsOnWheel({ deltaX: 240, deltaY: 0, wheelDeltaX: -240, wheelDeltaY: 0 }, LINUX_UA)
    ).toBe(false)
    // WSLg（Wayland）のマウスのホイール
    expect(
      zoomsOnWheel({ deltaX: 0, deltaY: 108, wheelDeltaX: 0, wheelDeltaY: -108 }, LINUX_UA)
    ).toBe(false)
  })
})
