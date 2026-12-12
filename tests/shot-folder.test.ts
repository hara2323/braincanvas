import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KEEP_RECENT_MS, makeShotFolder, removeOldShots } from '../src/main/commands/shot-folder'

let sandbox: string
let place: string

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), 'shot-folder-test-'))
  place = join(sandbox, '.braincanvas')
  await mkdir(place)
})

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true })
})

/** parent の中に name のフォルダを作り、files を書き、最後に書いた時刻を ageMs だけ前にする */
async function shotFolder(
  parent: string,
  name: string,
  files: string[],
  ageMs: number
): Promise<string> {
  const path = join(parent, name)
  await mkdir(path, { recursive: true })
  for (const file of files) await writeFile(join(path, file), 'x')
  const when = new Date(Date.now() - ageMs)
  await utimes(path, when, when)
  return path
}

describe('makeShotFolder', () => {
  it('既定では、盤面ファイルと同じフォルダの shots/ の中に、盤面の名前と日時のフォルダを作る', async () => {
    const folder = await makeShotFolder(undefined, join(place, '計画.canvas'))
    expect(dirname(folder)).toBe(join(place, 'shots'))
    expect(basename(folder)).toMatch(/^計画-\d{8}-\d{6}-[A-Za-z0-9]{6}$/)
  })

  it('base があれば、その中に作る', async () => {
    const folder = await makeShotFolder(join(sandbox, 'out'), join(place, 'b.canvas'))
    expect(dirname(folder)).toBe(join(sandbox, 'out'))
  })
})

describe('removeOldShots', () => {
  const OLD = KEEP_RECENT_MS + 60_000

  it('同じ盤面の前の画像のフォルダを消し、ほかは残す', async () => {
    const shots = join(place, 'shots')
    const board = join(place, 'b.canvas')
    await shotFolder(shots, 'b-20261201-100000-AAAAAA', ['01.png', '02.png'], OLD)
    await shotFolder(shots, 'b-20261201-100100-BBBBBB', [], OLD)
    // 残すもの：1 分以内に撮ったもの、別の盤面、画像のほかに何か入っているもの、名前の形が違うもの
    await shotFolder(shots, 'b-20261201-100200-CCCCCC', ['01.png'], 10_000)
    await shotFolder(shots, 'bb-20261201-100000-DDDDDD', ['01.png'], OLD)
    await shotFolder(shots, 'b-20261201-100300-EEEEEE', ['01.png', 'memo.txt'], OLD)
    await shotFolder(shots, 'b-mine', ['01.png'], OLD)
    await writeFile(join(shots, 'b-20261201-100400-FFFFFF'), 'x')
    const latest = await shotFolder(shots, 'b-20261201-110000-GGGGGG', ['01.png'], OLD)

    await removeOldShots(latest, board)
    expect((await readdir(shots)).sort()).toEqual([
      'b-20261201-100200-CCCCCC',
      'b-20261201-100300-EEEEEE',
      'b-20261201-100400-FFFFFF',
      'b-20261201-110000-GGGGGG',
      'b-mine',
      'bb-20261201-100000-DDDDDD'
    ])
  })

  it('盤面の名前に正規表現の記号があっても、ほかの盤面のフォルダを消さない', async () => {
    const shots = join(place, 'shots')
    await shotFolder(shots, 'aXb (1)-20261201-100000-AAAAAA', ['01.png'], OLD)
    await shotFolder(shots, 'a.b (1)-20261201-100000-BBBBBB', ['01.png'], OLD)
    const latest = await shotFolder(shots, 'a.b (1)-20261201-110000-CCCCCC', ['01.png'], 0)
    await removeOldShots(latest, join(place, 'a.b (1).canvas'))
    expect((await readdir(shots)).sort()).toEqual([
      'a.b (1)-20261201-110000-CCCCCC',
      'aXb (1)-20261201-100000-AAAAAA'
    ])
  })
})
