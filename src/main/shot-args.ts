/** 盤面を撮る頼み。`braincanvas shot <盤面ファイル> [--frame <枠の名前か id>] [--out <フォルダ>]` から来る */
export interface ShotRequest {
  /** 盤面ファイルのパス（コマンドが絶対パスにして渡す） */
  board: string
  /** 撮る枠の名前か id。なければ盤面全体 */
  frame?: string
  /** 画像を書くフォルダ。なければ OS の一時フォルダ */
  out?: string
}

export type ShotArgs = { ok: true; request: ShotRequest } | { ok: false; error: string }

/**
 * 起動の引数から、盤面を撮る頼みを取り出す。撮る起動でなければ null。
 * argv は process.argv、defaultApp は process.defaultApp（`electron <入口>` で起動したときは true で、
 * 入口が 2 番目に入る）。最初の `-` で始まらない引数が `shot` なら撮る起動とする
 * （フォルダを開く起動では、コマンドがフォルダを絶対パスにして渡すので `shot` にはならない）。
 * `--frame` と `--out` のほかの `-` で始まる引数は、Chromium のものとみなして飛ばす
 */
export function readShotArgs(argv: readonly string[], defaultApp: boolean): ShotArgs | null {
  const args = argv.slice(defaultApp ? 2 : 1)
  const start = args.findIndex((arg) => !arg.startsWith('-'))
  if (start < 0 || args[start] !== 'shot') return null
  const positional: string[] = []
  const options: { frame?: string; out?: string } = {}
  const rest = args.slice(start + 1)
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg === '--frame' || arg === '--out') {
      const value = rest[i + 1]
      if (value === undefined || value === '') {
        return { ok: false, error: `${arg} の後に値がありません` }
      }
      options[arg === '--frame' ? 'frame' : 'out'] = value
      i++
    } else if (!arg.startsWith('-')) {
      positional.push(arg)
    }
  }
  if (positional.length === 0) return { ok: false, error: '盤面ファイルを指定してください' }
  if (positional.length > 1) {
    return { ok: false, error: `盤面ファイルは 1 つだけ指定してください: ${positional.join(' ')}` }
  }
  return { ok: true, request: { board: positional[0], ...options } }
}
