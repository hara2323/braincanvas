import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseBoard } from '../board/board-file'
import { describeRegion, planShots, type ShotJob, type ShotRegion } from '../board/shot-plan'
import type { ShotRequest } from './shot-args'

// 撮り終えるまでの時間の上限。超えたら、わけを出して終える
const SHOT_TIMEOUT_MS = 60_000

/** 撮った 1 枚 */
interface Taken {
  file: string
  region: ShotRegion
}

/**
 * 盤面を撮る（`braincanvas shot`）。撮る範囲を決め、撮るための画面を窓を出さずに描き、範囲ごとに PNG に書いて、
 * そのパスを標準出力に出してアプリを終える。盤面ファイルには書かない。
 * openWindow は、width×height の窓を出さずに作って返し、撮るための画面を読み込み始める
 * （読み込み終えるのを待たずに返す。画面からの問い合わせが、窓を覚える前に届かないように）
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
    return finish(1, `盤面ファイルを読めません: ${boardPath}`)
  }
  let planned: ReturnType<typeof planShots>
  try {
    planned = planShots(
      parseBoard(text),
      request.frame === undefined ? {} : { frame: request.frame }
    )
  } catch {
    return finish(1, `盤面ファイルが JSON として読めません: ${boardPath}`)
  }
  if (!planned.ok) return finish(1, planned.error)
  const { regions, unplaced } = planned.plan

  // 撮るたびに新しいフォルダに書く（前に撮った画像と混ざらないように）。
  // 名前は盤面の名前と日時に、ランダムな文字を足す（同じ秒に続けて撮っても、別のフォルダにする）
  const base =
    request.out === undefined ? join(tmpdir(), 'braincanvas-shots') : resolve(request.out)
  let folder: string
  try {
    await mkdir(base, { recursive: true })
    folder = await mkdtemp(
      join(base, `${basename(boardPath, '.canvas')}-${timestamp(new Date())}-`)
    )
  } catch {
    return finish(1, `画像を書くフォルダを作れません: ${base}`)
  }

  const taken: Taken[] = []
  let window: BrowserWindow | null = null
  const fromShotWindow = (event: IpcMainInvokeEvent): boolean =>
    window !== null && event.sender === window.webContents
  const timer = setTimeout(
    () => finish(1, `${SHOT_TIMEOUT_MS / 1000} 秒以内に撮り終えませんでした`),
    SHOT_TIMEOUT_MS
  )

  ipcMain.handle('shot-load', (event): ShotJob => {
    if (!fromShotWindow(event)) throw new Error('撮るための画面ではない')
    return { text, regions }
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
    if (!fromShotWindow(event)) return
    clearTimeout(timer)
    finish(0, null, report(boardPath, taken, unplaced))
  })
  ipcMain.handle('shot-fail', (event, message: unknown): void => {
    if (!fromShotWindow(event)) return
    clearTimeout(timer)
    finish(1, `撮れませんでした: ${String(message)}`)
  })

  const width = Math.max(...regions.map((region) => region.pixelWidth))
  const height = Math.max(...regions.map((region) => region.pixelHeight))
  window = openWindow(width, height)
  window.webContents.on('did-fail-load', (_event, _code, description) =>
    finish(1, `撮るための画面を開けません: ${description}`)
  )
  window.webContents.on('render-process-gone', () => finish(1, '撮るための画面が止まりました'))
}

/** 撮った画像の一覧。1 枚ごとに、パス・何を撮ったか・大きさ・トークンの目安を出す */
function report(boardPath: string, taken: readonly Taken[], unplaced: number): string {
  const lines = [`盤面: ${boardPath}`]
  for (const { file, region } of taken) {
    lines.push(
      `${file}  ${describeRegion(region)}  ${region.pixelWidth}x${region.pixelHeight}px  約 ${region.tokens.toLocaleString('en-US')} トークン`
    )
  }
  if (unplaced > 0) {
    lines.push(
      `まだ置かれていないノードが ${unplaced} つあり、写していません（アプリで開くと置かれます）`
    )
  }
  return lines.join('\n') + '\n'
}

// 終え始めたか（時間切れと撮り終えたのが重なっても、出すのは 1 回だけ）
let finishing = false

/** 結果かわけを出してから、アプリを終える。出し終える前に終えると、パイプでは出力が欠けるため、書き終えるのを待つ */
function finish(code: number, error: string | null, output = ''): void {
  if (finishing) return
  finishing = true
  const stream = error === null ? process.stdout : process.stderr
  const text = error === null ? output : `braincanvas: ${error}\n`
  stream.write(text, () => app.exit(code))
}

/** フォルダの名前に使う日時（20261211-021530） */
function timestamp(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  )
}
