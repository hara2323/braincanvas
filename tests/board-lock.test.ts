import { mkdtemp, mkdir, readdir, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { withBoardLock } from '../src/main/commands/board-lock'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('withBoardLock', () => {
  it('同じ盤面の鍵は 1 つずつしか取れず、終えたら外す', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'board-lock-'))
    const log: string[] = []
    const run = (name: string) => async (): Promise<string> => {
      log.push(`${name} start`)
      await sleep(50)
      log.push(`${name} end`)
      return name
    }
    const [a, b] = await Promise.all([
      withBoardLock('/b/x.canvas', run('a'), { folder }),
      withBoardLock('/b/x.canvas', run('b'), { folder })
    ])
    expect([a?.value, b?.value].sort()).toEqual(['a', 'b'])
    // 片方が終えてから、もう片方が始まる
    expect(log[1]).toMatch(/end$/)
    expect(log[2]).toMatch(/start$/)
    expect(await readdir(folder)).toEqual([])
  })

  it('止まった起動が残した古い鍵は外して取り、待っても空かなければ null', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'board-lock-'))
    const lock = join(folder, createHash('sha1').update('/b/x.canvas').digest('hex'))
    await mkdir(lock)
    expect(
      await withBoardLock('/b/x.canvas', async () => 'ran', { folder, timeoutMs: 100 })
    ).toBeNull()
    const old = new Date(Date.now() - 60_000)
    await utimes(lock, old, old)
    expect(await withBoardLock('/b/x.canvas', async () => 'ran', { folder })).toEqual({
      value: 'ran'
    })
  })
})
