import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * 起動の引数から、開くフォルダの指定を取り出す。なければ null。
 * argv は process.argv、defaultApp は process.defaultApp（`electron <入口>` で起動したときは true で、
 * 入口が 2 番目に入る）。Chromium の引数（`-` で始まるもの）は飛ばす
 */
export function launchFolderArg(argv: readonly string[], defaultApp: boolean): string | null {
  const args = argv.slice(defaultApp ? 2 : 1)
  return args.find((arg) => !arg.startsWith('-')) ?? null
}

/** 起動の引数で渡されたフォルダの絶対パス。渡されていないか、フォルダでなければ null */
export async function readLaunchFolder(
  argv: readonly string[],
  defaultApp: boolean
): Promise<string | null> {
  const arg = launchFolderArg(argv, defaultApp)
  if (arg === null) return null
  const folder = resolve(arg)
  try {
    return (await stat(folder)).isDirectory() ? folder : null
  } catch {
    return null
  }
}
