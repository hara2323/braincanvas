// 撮った画像を書くフォルダ。既定は盤面ファイルと同じ .braincanvas/ の中の shots/ で、撮るたびに新しいフォルダを作る。
// 撮り終えたら、同じ盤面の前の画像のフォルダを消す（撮り続けても溜まらないように）

import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

/** 盤面ファイルの置き場所（.braincanvas/）の中の、画像を書くフォルダの名前 */
export const SHOTS_FOLDER = 'shots'

/** これより前に撮ったものだけを消す（同時に撮っている画像を、読む前に消さないため） */
export const KEEP_RECENT_MS = 60_000

/**
 * 画像を書く新しいフォルダを、base（なければ盤面ファイルと同じフォルダの shots/）の中に作って返す
 * （前に撮った画像と混ざらないように）。名前は盤面の名前と日時に、ランダムな文字を足す（同じ秒に続けて撮っても、別のフォルダにする）。
 * 作れなければ、わけを持つ Error で断る
 */
export async function makeShotFolder(base: string | undefined, boardPath: string): Promise<string> {
  const parent = base === undefined ? join(dirname(boardPath), SHOTS_FOLDER) : resolve(base)
  try {
    await mkdir(parent, { recursive: true })
    return await mkdtemp(join(parent, `${boardName(boardPath)}-${timestamp(new Date())}-`))
  } catch {
    throw new Error(`画像を書くフォルダを作れません: ${parent}`)
  }
}

/**
 * folder（makeShotFolder で作り、撮り終えたフォルダ）と同じ所にある、同じ盤面の前の画像のフォルダを消す。
 * 消すのは、名前が makeShotFolder の形で、中身が画像（01.png など）だけで、最後に書いてから KEEP_RECENT_MS より
 * たっているものだけ（人が置いたものや、同時に撮っているものは消さない）。消せなくても撮った画像は使えるので、断らない
 */
export async function removeOldShots(
  folder: string,
  boardPath: string,
  now = Date.now()
): Promise<void> {
  const parent = dirname(folder)
  const pattern = new RegExp(`^${escapeRegExp(boardName(boardPath))}-\\d{8}-\\d{6}-[A-Za-z0-9]{6}$`)
  let entries: string[]
  try {
    entries = await readdir(parent)
  } catch {
    return
  }
  for (const name of entries) {
    const path = join(parent, name)
    if (path === folder || !pattern.test(name)) continue
    try {
      const info = await stat(path)
      if (!info.isDirectory() || now - info.mtimeMs < KEEP_RECENT_MS) continue
      const files = await readdir(path)
      if (!files.every((file) => /^\d+\.png$/.test(file))) continue
      await rm(path, { recursive: true, force: true })
    } catch {
      // 消せなかったものは残す
    }
  }
}

function boardName(boardPath: string): string {
  return basename(boardPath, '.canvas')
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 日時を、フォルダの名前に使う形（20261211-071321）にする */
function timestamp(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  )
}
