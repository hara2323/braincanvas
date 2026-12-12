import type { BrowserWindow } from 'electron'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { applyBoardEdits } from '../../board/board-edit'
import { parseBoard } from '../../board/board-file'
import type { Board } from '../../board/board-model'
import { readEditOps } from '../../board/edit-ops'
import { measureKey, measureRequests, planEdits } from '../../board/edit-plan'
import { formatEditReport, type EditOutcome } from '../../board/edit-report'
import { planEditShots } from '../../board/shot-plan'
import { withBoardLock } from './board-lock'
import type { EditRequest } from './command-args'
import { finishCommand } from './command-output'
import { measureCards } from './measure-cards'
import { shotLines, takeShots } from './shot-command'
import { makeShotFolder, removeOldShots } from './shot-folder'

/** 窓を出さずに作る窓。measure はカードの高さを測る画面、shot は盤面を撮る画面を読み込み始める */
export interface EditWindows {
  measure: (width: number, height: number) => BrowserWindow
  shot: (width: number, height: number) => BrowserWindow
}

// 測っている間などに盤面が外から書き換わったとき、読み直してやり直す回数の上限
const MAX_ATTEMPTS = 5

const STDIN_HINT = "例：braincanvas edit <盤面ファイル> <<'EOF' ... EOF"

/**
 * 標準入力の操作をまとめて盤面に当てる（`braincanvas edit`）。座標は edit-plan の決まりで決め、
 * 新しいカードと文・幅を変えるカードの高さは、窓を出さずにアプリと同じ部品で描いて測る。
 * 書く直前に盤面を読み直し、測っている間に外から書き換わっていたら、読み直した盤面でやり直す。
 * どれか 1 つの操作でも当てられなければ、何も書かずに、わけを出す。dryRun なら書かずに結果だけを出す。
 * shot があれば、書いた後（dryRun なら書くとなる）の盤面の触った所を撮り、画像の一覧を結果に足す
 */
export async function runEdit(request: EditRequest, windows: EditWindows): Promise<void> {
  const boardPath = resolve(request.board)
  if (process.stdin.isTTY) {
    return finishCommand(1, `操作を標準入力で渡してください（${STDIN_HINT}）`)
  }
  let input: string
  try {
    input = await readStdin()
  } catch {
    return finishCommand(1, '標準入力を読めません')
  }
  const read = readEditOps(input)
  if (!read.ok) return finishCommand(1, read.error)

  // 測った高さ（やり直すときは、測っていないものだけを測る）
  const heights = new Map<string, number>()
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const loaded = await loadBoard(boardPath)
    if ('error' in loaded) return finishCommand(1, loaded.error)
    const { source, board } = loaded

    const unmeasured = measureRequests(board, read.ops).filter(
      (each) => !heights.has(measureKey(each.text, each.width))
    )
    if (unmeasured.length > 0) {
      let measured: number[]
      try {
        measured = await measureCards(unmeasured, windows.measure)
      } catch (error) {
        return finishCommand(1, error instanceof Error ? error.message : String(error))
      }
      unmeasured.forEach((each, index) =>
        heights.set(measureKey(each.text, each.width), measured[index])
      )
    }

    const planned = planEdits(board, read.ops, {
      heightOf: (text, width) => heights.get(measureKey(text, width))
    })
    if (!planned.ok) return finishCommand(1, planned.error)
    const text = applyBoardEdits(source, planned.plan.edits)
    const outcome: EditOutcome =
      text === source ? 'unchanged' : request.dryRun ? 'dry-run' : 'written'
    if (outcome === 'written') {
      const written = await writeIfUnchanged(boardPath, source, text)
      if (written === 'changed') continue
      if (written !== 'ok') return finishCommand(1, written.error)
    }
    const after = parseBoard(text)
    const report = formatEditReport(board, after, planned.plan, outcome)
    const lines = [`盤面: ${boardPath}`, report.trimEnd()]
    if (request.shot) {
      const shot = { base: request.out, boardPath, text, outcome }
      lines.push(...(await shootEdit(shot, after, planned.plan.touched, windows.shot)))
    }
    return finishCommand(0, null, lines.join('\n') + '\n')
  }
  finishCommand(
    1,
    '盤面が外から書き換わり続けているため、書けませんでした。少し待ってからやり直してください'
  )
}

const SHOT_HEADINGS: Record<EditOutcome, string> = {
  written: '撮った画像（書いた後の盤面）',
  'dry-run': '撮った画像（書くとこうなる盤面。書いていません）',
  unchanged: '撮った画像（今の盤面）'
}

/**
 * edit の後の盤面（中身 text、読んだもの board）の、触った所（touched）を含む一番上の枠ごとを撮り、結果に足す行を返す。
 * 撮れなくても edit は済んでいるので、失敗では終えず、わけの行を返す
 */
async function shootEdit(
  shot: { base: string | undefined; boardPath: string; text: string; outcome: EditOutcome },
  board: Board,
  touched: ReadonlySet<string>,
  openWindow: EditWindows['shot']
): Promise<string[]> {
  const planned = planEditShots(board, touched)
  if (!planned.ok) return [`画像は撮れませんでした: ${planned.error}`]
  if (planned.plan.regions.length === 0) return ['画像は撮っていません（触った所がありません）']
  try {
    const folder = await makeShotFolder(shot.base, shot.boardPath)
    const taken = await takeShots(shot.text, planned.plan.regions, folder, openWindow)
    await removeOldShots(folder, shot.boardPath)
    return [
      SHOT_HEADINGS[shot.outcome],
      ...shotLines(taken, planned.plan.unplaced).map((line) => `  ${line}`)
    ]
  } catch (error) {
    return [`画像は撮れませんでした: ${error instanceof Error ? error.message : String(error)}`]
  }
}

/** 標準入力を終わりまで読む */
function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk: string) => {
      data += chunk
    })
    process.stdin.on('end', () => resolve(data))
    process.stdin.on('error', reject)
  })
}

async function loadBoard(
  boardPath: string
): Promise<{ source: string; board: Board } | { error: string }> {
  let source: string
  try {
    source = await readFile(boardPath, 'utf8')
  } catch {
    return { error: `盤面ファイルを読めません: ${boardPath}` }
  }
  try {
    return { source, board: parseBoard(source) }
  } catch {
    return { error: `盤面ファイルが JSON として読めません: ${boardPath}` }
  }
}

type WriteResult = 'ok' | 'changed' | { error: string }

/**
 * 盤面ファイルが source のままなら text を書く。書き換わっていたら書かずに 'changed' を返す。
 * 同時に動くほかの edit が読み比べてから書くまでの間に割り込まないよう、その間は盤面ごとの鍵を持つ。
 * 途中で止まっても盤面ファイルが半端にならないよう、同じフォルダの一時ファイルから名前を差し替える（アプリの保存と同じ）
 */
async function writeIfUnchanged(
  boardPath: string,
  source: string,
  text: string
): Promise<WriteResult> {
  let locked: { value: WriteResult } | null
  try {
    locked = await withBoardLock(boardPath, () => compareAndWrite(boardPath, source, text))
  } catch {
    return { error: '書き込みの鍵を取れません' }
  }
  return locked?.value ?? { error: 'ほかの edit が盤面に書き終えないため、書けませんでした' }
}

async function compareAndWrite(
  boardPath: string,
  source: string,
  text: string
): Promise<WriteResult> {
  let current: string
  try {
    current = await readFile(boardPath, 'utf8')
  } catch {
    return { error: `盤面ファイルを読めません: ${boardPath}` }
  }
  if (current !== source) return 'changed'
  const temporary = `${boardPath}.${process.pid}.tmp`
  try {
    await writeFile(temporary, text, 'utf8')
    await rename(temporary, boardPath)
  } catch {
    await rm(temporary, { force: true })
    return { error: `盤面ファイルに書けません: ${boardPath}` }
  }
  return 'ok'
}
