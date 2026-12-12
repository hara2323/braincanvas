import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseBoard } from '../../board/board-file'
import { describeRegion, planShots, type ShotJob, type ShotRegion } from '../../board/shot-plan'
import type { ShotRequest } from './command-args'
import { finishCommand } from './command-output'

// 撮り終えるまでの時間の上限
const SHOT_TIMEOUT_MS = 60_000

const CHANNELS = ['shot-load', 'shot-capture', 'shot-done', 'shot-fail'] as const

/** 撮った 1 枚 */
export interface Taken {
  file: string
  region: ShotRegion
}

/**
 * 盤面を撮る（`braincanvas shot`）。撮る範囲を決め、撮るための画面を窓を出さずに描き、範囲ごとに PNG に書いて、
 * そのパスを標準出力に出してアプリを終える。盤面ファイルには書かない
 */
export async function runShot(
  request: ShotRequest,
  openWindow: (width: number, height: number) => BrowserWindow
): Promise<void> {
  const boardPath = resolve(request.board)
  let text: string
  try {
    text = await readFile(boardPath, 'utf8')
  } catch {
    return finishCommand(1, `盤面ファイルを読めません: ${boardPath}`)
  }
  let planned: ReturnType<typeof planShots>
  try {
    planned = planShots(
      parseBoard(text),
      request.frame === undefined ? {} : { frame: request.frame }
    )
  } catch {
    return finishCommand(1, `盤面ファイルが JSON として読めません: ${boardPath}`)
  }
  if (!planned.ok) return finishCommand(1, planned.error)
  const { regions, unplaced } = planned.plan
  try {
    const folder = await makeShotFolder(request.out, boardPath)
    const taken = await takeShots(text, regions, folder, openWindow)
    finishCommand(0, null, [`盤面: ${boardPath}`, ...shotLines(taken, unplaced)].join('\n') + '\n')
  } catch (error) {
    finishCommand(1, error instanceof Error ? error.message : String(error))
  }
}

/**
 * 画像を書く新しいフォルダを、base（なければ OS の一時フォルダの braincanvas-shots）の中に作って返す
 * （前に撮った画像と混ざらないように）。名前は盤面の名前と日時に、ランダムな文字を足す（同じ秒に続けて撮っても、別のフォルダにする）。
 * 作れなければ、わけを持つ Error で断る
 */
export async function makeShotFolder(base: string | undefined, boardPath: string): Promise<string> {
  const parent = base === undefined ? join(tmpdir(), 'braincanvas-shots') : resolve(base)
  try {
    await mkdir(parent, { recursive: true })
    return await mkdtemp(
      join(parent, `${basename(boardPath, '.canvas')}-${timestamp(new Date())}-`)
    )
  } catch {
    throw new Error(`画像を書くフォルダを作れません: ${parent}`)
  }
}

/**
 * 盤面ファイルの中身 text を、撮るための画面に窓を出さずに描き、regions の範囲ごとに folder へ PNG で書く（撮った順に返す）。
 * 撮れなければ、わけを持つ Error で断る。openWindow は、width×height の窓を出さずに作って返し、撮るための画面を読み込み始める
 * （読み込み終えるのを待たずに返す。画面からの問い合わせが、窓を覚える前に届かないように）
 */
export function takeShots(
  text: string,
  regions: readonly ShotRegion[],
  folder: string,
  openWindow: (width: number, height: number) => BrowserWindow
): Promise<Taken[]> {
  return new Promise((resolve, reject) => {
    const taken: Taken[] = []
    let window: BrowserWindow | null = null
    let settled = false
    const fromShotWindow = (event: IpcMainInvokeEvent): boolean =>
      window !== null && event.sender === window.webContents
    const finish = (result: Taken[] | Error): void => {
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
      () => finish(new Error(`${SHOT_TIMEOUT_MS / 1000} 秒以内に撮り終えませんでした`)),
      SHOT_TIMEOUT_MS
    )

    ipcMain.handle('shot-load', (event): ShotJob => {
      if (!fromShotWindow(event)) throw new Error('撮るための画面ではない')
      return { text, regions: [...regions] }
    })
    // index 番目の範囲を、画面の左上から撮る（画面は、その範囲が左上に来るように描いてある）
    ipcMain.handle('shot-capture', async (event, index: unknown): Promise<void> => {
      const region = typeof index === 'number' ? regions[index] : undefined
      if (!fromShotWindow(event) || window === null || region === undefined) {
        throw new Error('撮れない')
      }
      const image = await window.webContents.capturePage(
        { x: 0, y: 0, width: region.pixelWidth, height: region.pixelHeight },
        { stayHidden: true }
      )
      const file = join(folder, `${String(taken.length + 1).padStart(2, '0')}.png`)
      await writeFile(file, image.toPNG())
      taken.push({ file, region })
    })
    ipcMain.handle('shot-done', (event): void => {
      if (fromShotWindow(event)) finish(taken)
    })
    ipcMain.handle('shot-fail', (event, message: unknown): void => {
      if (fromShotWindow(event)) finish(new Error(`撮れませんでした: ${String(message)}`))
    })

    const width = Math.max(...regions.map((region) => region.pixelWidth))
    const height = Math.max(...regions.map((region) => region.pixelHeight))
    window = openWindow(width, height)
    window.webContents.on('did-fail-load', (_event, _code, description) =>
      finish(new Error(`撮るための画面を開けません: ${description}`))
    )
    window.webContents.on('render-process-gone', () =>
      finish(new Error('撮るための画面が止まりました'))
    )
  })
}

/** 撮った画像の一覧。1 枚ごとに、パス・何を撮ったか・大きさ・トークンの目安を出す */
export function shotLines(taken: readonly Taken[], unplaced: number): string[] {
  const lines = taken.map(
    ({ file, region }) =>
      `${file}  ${describeRegion(region)}  ${region.pixelWidth}x${region.pixelHeight}px  約 ${region.tokens.toLocaleString('en-US')} トークン`
  )
  if (unplaced > 0) {
    lines.push(
      `まだ置かれていないノードが ${unplaced} つあり、写していません（アプリで開くと置かれます）`
    )
  }
  return lines
}

/** フォルダの名前に使う日時（20261211-021530） */
function timestamp(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  )
}
