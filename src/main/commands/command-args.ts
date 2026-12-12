// コマンド（bin/braincanvas）から、窓を出さずに盤面を扱う起動の引数。
// `braincanvas <コマンド> <盤面ファイル> [オプション]` の形で、アプリには `<コマンド> ...` がそのまま渡る

/** 盤面を撮る頼み。`braincanvas shot <盤面ファイル> [--frame <枠の名前か id>] [--out <フォルダ>]` */
export interface ShotRequest {
  command: 'shot'
  /** 盤面ファイルのパス（コマンドが絶対パスにして渡す） */
  board: string
  /** 撮る枠の名前か id。なければ盤面全体 */
  frame?: string
  /** 画像を書くフォルダ。なければ盤面ファイルと同じフォルダの shots/ */
  out?: string
}

/** 盤面の中身をテキストにする頼み。`braincanvas outline <盤面ファイル> [--frame <枠の名前か id>] [--text]` */
export interface OutlineRequest {
  command: 'outline'
  board: string
  /** 出す枠の名前か id。なければ盤面全体 */
  frame?: string
  /** カードの文を全部出すか（出さなければ 1 行目だけ） */
  text: boolean
}

/** 操作をまとめて盤面に当てる頼み。`braincanvas edit <盤面ファイル> [--dry-run] [--shot [--out <フォルダ>]]`。
 * 操作は標準入力で受け取る */
export interface EditRequest {
  command: 'edit'
  board: string
  /** 書かずに、書くとどうなるかだけを出すか */
  dryRun: boolean
  /** 書いた後（dryRun なら書くとなる）の盤面の、触った所を撮るか */
  shot: boolean
  /** 撮った画像を書くフォルダ。なければ盤面ファイルと同じフォルダの shots/ */
  out?: string
}

export type CommandRequest = ShotRequest | OutlineRequest | EditRequest

export type CommandName = CommandRequest['command']

/** コマンドの頼み、書き方を出す頼み（help にそのコマンドの名前）、または引数の誤り */
export type CommandArgs =
  | { ok: true; request: CommandRequest }
  | { ok: true; help: CommandName }
  | { ok: false; error: string }

/** コマンドごとの、値をとるオプション */
export const VALUE_OPTIONS: Record<CommandName, readonly string[]> = {
  shot: ['--frame', '--out'],
  outline: ['--frame'],
  edit: ['--out']
}

/** コマンドごとの、値をとらないオプション */
export const FLAG_OPTIONS: Record<CommandName, readonly string[]> = {
  shot: [],
  outline: ['--text'],
  edit: ['--dry-run', '--shot']
}

function isCommandName(value: string): value is CommandName {
  return Object.hasOwn(VALUE_OPTIONS, value)
}

/**
 * 起動の引数から、コマンドの頼みを取り出す。コマンドの起動でなければ null。
 * argv は process.argv、defaultApp は process.defaultApp（`electron <入口>` で起動したときは true で、
 * 入口が 2 番目に入る）。最初の `-` で始まらない引数がコマンドの名前なら、コマンドの起動とする
 * （フォルダを開く起動では、コマンドがフォルダを絶対パスにして渡すので、コマンドの名前にはならない）。
 * コマンドの名前の後のどこかに -h か --help があれば、ほかの引数は見ずに、そのコマンドの書き方を出す頼みにする。
 * コマンドの名前より前の `-` で始まる引数は、Chromium のもの（パッケージにした起動の --no-sandbox など）とみなして飛ばす。
 * 名前より後ろの知らないオプションでは止める（--dryrun のような打ち間違いで、試しのつもりが盤面に書かないように）
 */
export function readCommandArgs(argv: readonly string[], defaultApp: boolean): CommandArgs | null {
  const args = argv.slice(defaultApp ? 2 : 1)
  const start = args.findIndex((arg) => !arg.startsWith('-'))
  const name = args[start]
  if (start < 0 || !isCommandName(name)) return null
  const rest = args.slice(start + 1)
  if (rest.some((arg) => arg === '-h' || arg === '--help')) return { ok: true, help: name }
  const positional: string[] = []
  const values: Record<string, string> = {}
  const flags = new Set<string>()
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (VALUE_OPTIONS[name].includes(arg)) {
      const value = rest[i + 1]
      if (value === undefined || value === '') {
        return { ok: false, error: `${arg} の後に値がありません` }
      }
      values[arg] = value
      i++
    } else if (FLAG_OPTIONS[name].includes(arg)) {
      flags.add(arg)
      // 前の書き方（edit の --shot <フォルダ>）も通す：盤面ファイルの後で、--shot の次が `-` で始まらなければ、
      // 画像を書くフォルダとみなす（会話の始めに読んだ古い skill のまま使われても、止めないため）
      const next = rest[i + 1]
      if (
        name === 'edit' &&
        arg === '--shot' &&
        positional.length > 0 &&
        next !== undefined &&
        !next.startsWith('-')
      ) {
        values['--out'] = next
        i++
      }
    } else if (arg.startsWith('-')) {
      return {
        ok: false,
        error: `知らないオプションです: ${arg}（書き方は braincanvas ${name} --help）`
      }
    } else {
      positional.push(arg)
    }
  }
  if (positional.length === 0) return { ok: false, error: '盤面ファイルを指定してください' }
  if (positional.length > 1) {
    return { ok: false, error: `盤面ファイルは 1 つだけ指定してください: ${positional.join(' ')}` }
  }
  const board = positional[0]
  const optional = (key: string, option: string): Record<string, string> =>
    values[option] === undefined ? {} : { [key]: values[option] }
  switch (name) {
    case 'shot':
      return {
        ok: true,
        request: {
          command: 'shot',
          board,
          ...optional('frame', '--frame'),
          ...optional('out', '--out')
        }
      }
    case 'outline':
      return {
        ok: true,
        request: {
          command: 'outline',
          board,
          ...optional('frame', '--frame'),
          text: flags.has('--text')
        }
      }
    case 'edit':
      if (values['--out'] !== undefined && !flags.has('--shot')) {
        return {
          ok: false,
          error: '--out は --shot と一緒に使ってください（撮った画像を書くフォルダです）'
        }
      }
      return {
        ok: true,
        request: {
          command: 'edit',
          board,
          dryRun: flags.has('--dry-run'),
          shot: flags.has('--shot'),
          ...optional('out', '--out')
        }
      }
  }
}
