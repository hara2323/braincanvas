// 盤面ファイルごとの、書き込みの鍵。同時に動く edit どうしが、読み比べてから書き終えるまでの間に割り込まないようにする。
// 鍵は、一時フォルダの中に盤面のパスごとのフォルダを作って表す（作るのは 1 つの起動だけが成功する）。
// 盤面のフォルダには置かない（アプリの見張りに触れず、残っても目に入らないように）
import { createHash } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface LockOptions {
  /** 鍵を置くフォルダ（テストで変えるため） */
  folder?: string
  /** これより古い鍵は、止まった起動が残したものとみなして外す */
  staleMs?: number
  /** 鍵が空くのを待つ長さの上限 */
  timeoutMs?: number
}

const DEFAULT_FOLDER = join(tmpdir(), 'braincanvas-cli-locks')
// 鍵を持つのは読み比べと書き込みの間だけ（ふつうは数ミリ秒）なので、10 秒たっても残っていれば止まった起動のもの
const STALE_MS = 10_000
const TIMEOUT_MS = 15_000
const POLL_MS = 20

/** 盤面ファイルの鍵を取って run を動かし、終えたら鍵を外す。待っても取れなければ null（run は動かさない） */
export async function withBoardLock<T>(
  boardPath: string,
  run: () => Promise<T>,
  options: LockOptions = {}
): Promise<{ value: T } | null> {
  const folder = options.folder ?? DEFAULT_FOLDER
  const staleMs = options.staleMs ?? STALE_MS
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  const lock = join(folder, createHash('sha1').update(boardPath).digest('hex'))
  await mkdir(folder, { recursive: true })
  const started = Date.now()
  for (;;) {
    try {
      await mkdir(lock)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const since = await lockAge(lock)
    if (since !== undefined && since > staleMs) {
      await rm(lock, { recursive: true, force: true })
      continue
    }
    if (Date.now() - started > timeoutMs) return null
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  try {
    return { value: await run() }
  } finally {
    await rm(lock, { recursive: true, force: true })
  }
}

/** 鍵が置かれてからの時間。鍵がなくなっていれば undefined */
async function lockAge(lock: string): Promise<number | undefined> {
  try {
    return Date.now() - (await stat(lock)).mtimeMs
  } catch {
    return undefined
  }
}
