import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { countUnreadNodes, findUnreadLayouts, parseBoard } from '../../board/board-file'
import { formatOutline } from '../../board/board-outline'
import type { OutlineRequest } from './command-args'
import { finishCommand } from './command-output'

/** 盤面の中身をテキストにして出す（`braincanvas outline`）。窓は作らない。盤面ファイルには書かない */
export async function runOutline(request: OutlineRequest): Promise<void> {
  const boardPath = resolve(request.board)
  let text: string
  try {
    text = await readFile(boardPath, 'utf8')
  } catch {
    return finishCommand(1, `盤面ファイルを読めません: ${boardPath}`)
  }
  let result: ReturnType<typeof formatOutline>
  try {
    result = formatOutline(parseBoard(text), {
      ...(request.frame === undefined ? {} : { frame: request.frame }),
      text: request.text,
      ignored: countUnreadNodes(text),
      unreadLayouts: findUnreadLayouts(text)
    })
  } catch {
    return finishCommand(1, `盤面ファイルが JSON として読めません: ${boardPath}`)
  }
  if (!result.ok) return finishCommand(1, result.error)
  finishCommand(0, null, `盤面: ${boardPath}\n${result.text}`)
}
