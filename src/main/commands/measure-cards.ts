import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { MeasureRequest } from '../../board/edit-plan'

// 測り終えるまでの時間の上限
const MEASURE_TIMEOUT_MS = 60_000
// 測るための窓の大きさ（窓は出さない。カードは窓の外にはみ出しても描かれて測れる）
const WINDOW_WIDTH = 1280
const WINDOW_HEIGHT = 800

const CHANNELS = ['measure-load', 'measure-done', 'measure-fail'] as const

/**
 * カードの中身の高さを、アプリと同じ部品で窓を出さずに描いて測る（requests の順に返す）。測れなければ、わけを持つ Error で断る。
 * openWindow は、width×height の窓を出さずに作って返し、測るための画面を読み込み始める
 */
export function measureCards(
  requests: readonly MeasureRequest[],
  openWindow: (width: number, height: number) => BrowserWindow
): Promise<number[]> {
  return new Promise((resolve, reject) => {
    let window: BrowserWindow | null = null
    let settled = false
    const fromWindow = (event: IpcMainInvokeEvent): boolean =>
      window !== null && event.sender === window.webContents
    const finish = (result: number[] | Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      for (const channel of CHANNELS) ipcMain.removeHandler(channel)
      // 画面への返事を送り終えてから閉じる
      const opened = window
      setTimeout(() => {
        if (opened !== null && !opened.isDestroyed()) opened.destroy()
      }, 0)
      if (result instanceof Error) reject(result)
      else resolve(result)
    }
    const timer = setTimeout(
      () =>
        finish(
          new Error(`${MEASURE_TIMEOUT_MS / 1000} 秒以内にカードの高さを測り終えませんでした`)
        ),
      MEASURE_TIMEOUT_MS
    )

    ipcMain.handle('measure-load', (event): readonly MeasureRequest[] => {
      if (!fromWindow(event)) throw new Error('カードの高さを測る画面ではない')
      return requests
    })
    ipcMain.handle('measure-done', (event, heights: unknown): void => {
      if (!fromWindow(event)) return
      const valid =
        Array.isArray(heights) &&
        heights.length === requests.length &&
        heights.every(
          (height) => typeof height === 'number' && Number.isFinite(height) && height > 0
        )
      finish(valid ? (heights as number[]) : new Error('カードの高さを測れませんでした'))
    })
    ipcMain.handle('measure-fail', (event, message: unknown): void => {
      if (!fromWindow(event)) return
      finish(new Error(`カードの高さを測れませんでした: ${String(message)}`))
    })

    window = openWindow(WINDOW_WIDTH, WINDOW_HEIGHT)
    window.webContents.on('did-fail-load', (_event, _code, description) =>
      finish(new Error(`カードの高さを測る画面を開けません: ${description}`))
    )
    window.webContents.on('render-process-gone', () =>
      finish(new Error('カードの高さを測る画面が止まりました'))
    )
  })
}
