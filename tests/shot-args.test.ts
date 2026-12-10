import { describe, expect, it } from 'vitest'
import { readShotArgs } from '../src/main/shot-args'

// `electron <入口> ...` で起動したときの argv（defaultApp が true）
const argv = (...args: string[]): string[] => ['/path/to/electron', '/repo/out/launcher', ...args]

describe('readShotArgs', () => {
  it('shot でなければ撮る起動ではない', () => {
    expect(readShotArgs(argv(), true)).toBeNull()
    expect(readShotArgs(argv('/Users/me/repo'), true)).toBeNull()
    expect(readShotArgs(argv('--inspect', '/Users/me/shot'), true)).toBeNull()
  })

  it('盤面ファイルと、--frame・--out を読む', () => {
    expect(readShotArgs(argv('shot', '/b/x.canvas'), true)).toEqual({
      ok: true,
      request: { board: '/b/x.canvas' }
    })
    expect(
      readShotArgs(argv('shot', '--frame', '入力', '/b/x.canvas', '--out', '/tmp/s'), true)
    ).toEqual({ ok: true, request: { board: '/b/x.canvas', frame: '入力', out: '/tmp/s' } })
  })

  it('入口のない起動（パッケージにしたアプリ）でも読み、Chromium の引数は飛ばす', () => {
    expect(readShotArgs(['/App', '--no-sandbox', 'shot', '/b/x.canvas'], false)).toEqual({
      ok: true,
      request: { board: '/b/x.canvas' }
    })
  })

  it('盤面ファイルがない・2 つある・値のない --frame は、わけを返す', () => {
    expect(readShotArgs(argv('shot'), true)).toEqual({
      ok: false,
      error: '盤面ファイルを指定してください'
    })
    expect(readShotArgs(argv('shot', 'a.canvas', 'b.canvas'), true)).toEqual({
      ok: false,
      error: '盤面ファイルは 1 つだけ指定してください: a.canvas b.canvas'
    })
    expect(readShotArgs(argv('shot', 'a.canvas', '--frame'), true)).toEqual({
      ok: false,
      error: '--frame の後に値がありません'
    })
  })
})
