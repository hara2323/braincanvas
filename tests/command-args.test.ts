import { describe, expect, it } from 'vitest'
import { readCommandArgs } from '../src/main/commands/command-args'

// `electron <入口> ...` で起動したときの argv（defaultApp が true）
const argv = (...args: string[]): string[] => ['/path/to/electron', '/repo/out/cli', ...args]

describe('readCommandArgs', () => {
  it('コマンドの名前でなければ、コマンドの起動ではない', () => {
    expect(readCommandArgs(argv(), true)).toBeNull()
    expect(readCommandArgs(argv('/Users/me/repo'), true)).toBeNull()
    expect(readCommandArgs(argv('--inspect', '/Users/me/shot'), true)).toBeNull()
  })

  it('shot：盤面ファイルと、--frame・--out を読む', () => {
    expect(readCommandArgs(argv('shot', '/b/x.canvas'), true)).toEqual({
      ok: true,
      request: { command: 'shot', board: '/b/x.canvas' }
    })
    expect(
      readCommandArgs(argv('shot', '--frame', '入力', '/b/x.canvas', '--out', '/tmp/s'), true)
    ).toEqual({
      ok: true,
      request: { command: 'shot', board: '/b/x.canvas', frame: '入力', out: '/tmp/s' }
    })
  })

  it('outline：盤面ファイルと、--frame・--text を読む', () => {
    expect(readCommandArgs(argv('outline', '/b/x.canvas'), true)).toEqual({
      ok: true,
      request: { command: 'outline', board: '/b/x.canvas', text: false }
    })
    expect(
      readCommandArgs(argv('outline', '--text', '/b/x.canvas', '--frame', '入力'), true)
    ).toEqual({
      ok: true,
      request: { command: 'outline', board: '/b/x.canvas', frame: '入力', text: true }
    })
  })

  it('edit：盤面ファイルと、--dry-run を読む', () => {
    expect(readCommandArgs(argv('edit', '/b/x.canvas'), true)).toEqual({
      ok: true,
      request: { command: 'edit', board: '/b/x.canvas', dryRun: false, shot: false }
    })
    expect(readCommandArgs(argv('edit', '--dry-run', '/b/x.canvas'), true)).toEqual({
      ok: true,
      request: { command: 'edit', board: '/b/x.canvas', dryRun: true, shot: false }
    })
  })

  it('edit：--shot は値をとらず、画像を書くフォルダは --out でとる', () => {
    expect(readCommandArgs(argv('edit', '/b/x.canvas', '--dry-run', '--shot'), true)).toEqual({
      ok: true,
      request: { command: 'edit', board: '/b/x.canvas', dryRun: true, shot: true }
    })
    expect(readCommandArgs(argv('edit', '--shot', '/b/x.canvas'), true)).toEqual({
      ok: true,
      request: { command: 'edit', board: '/b/x.canvas', dryRun: false, shot: true }
    })
    expect(
      readCommandArgs(argv('edit', '/b/x.canvas', '--shot', '--out', '/tmp/shots'), true)
    ).toEqual({
      ok: true,
      request: {
        command: 'edit',
        board: '/b/x.canvas',
        dryRun: false,
        shot: true,
        out: '/tmp/shots'
      }
    })
    expect(readCommandArgs(argv('edit', '/b/x.canvas', '--out', '/tmp/shots'), true)).toEqual({
      ok: false,
      error: '--out は --shot と一緒に使ってください（撮った画像を書くフォルダです）'
    })
  })

  it('edit：前の書き方（盤面ファイルの後の --shot <フォルダ>）も、フォルダを --out として読む', () => {
    expect(
      readCommandArgs(argv('edit', '/b/x.canvas', '--dry-run', '--shot', '/tmp/shots'), true)
    ).toEqual({
      ok: true,
      request: {
        command: 'edit',
        board: '/b/x.canvas',
        dryRun: true,
        shot: true,
        out: '/tmp/shots'
      }
    })
  })

  it('-h・--help がどこかにあれば、ほかの引数は見ずに、そのコマンドの書き方を出す頼みにする', () => {
    expect(readCommandArgs(argv('edit', '--help'), true)).toEqual({ ok: true, help: 'edit' })
    expect(readCommandArgs(argv('outline', '-h'), true)).toEqual({ ok: true, help: 'outline' })
    expect(readCommandArgs(argv('shot', 'a.canvas', 'b.canvas', '--help'), true)).toEqual({
      ok: true,
      help: 'shot'
    })
  })

  it('コマンドの名前より後ろの知らないオプション（ほかのコマンドのオプションや打ち間違い）では止める', () => {
    expect(readCommandArgs(argv('outline', '/b/x.canvas', '--out', '/tmp/s'), true)).toEqual({
      ok: false,
      error: '知らないオプションです: --out（書き方は braincanvas outline --help）'
    })
    expect(readCommandArgs(argv('edit', '/b/x.canvas', '--dryrun'), true)).toEqual({
      ok: false,
      error: '知らないオプションです: --dryrun（書き方は braincanvas edit --help）'
    })
  })

  it('入口のない起動（パッケージにしたアプリ）でも読み、Chromium の引数は飛ばす', () => {
    expect(readCommandArgs(['/App', '--no-sandbox', 'shot', '/b/x.canvas'], false)).toEqual({
      ok: true,
      request: { command: 'shot', board: '/b/x.canvas' }
    })
  })

  it('盤面ファイルがない・2 つある・値のないオプションは、わけを返す', () => {
    expect(readCommandArgs(argv('shot'), true)).toEqual({
      ok: false,
      error: '盤面ファイルを指定してください'
    })
    expect(readCommandArgs(argv('shot', 'a.canvas', 'b.canvas'), true)).toEqual({
      ok: false,
      error: '盤面ファイルは 1 つだけ指定してください: a.canvas b.canvas'
    })
    expect(readCommandArgs(argv('shot', 'a.canvas', '--frame'), true)).toEqual({
      ok: false,
      error: '--frame の後に値がありません'
    })
  })
})
