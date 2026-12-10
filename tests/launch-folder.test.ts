import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { launchFolderArg, readLaunchFolder } from '../src/main/launch-folder'

const sampleRepo = fileURLToPath(new URL('./fixtures/sample-repo', import.meta.url))

describe('launchFolderArg', () => {
  it('コマンドからの起動（electron <入口> <フォルダ>）では、入口の後のフォルダを取り出す', () => {
    const argv = ['/bin/Electron', '/repo/out/launcher', '/work/repo']
    expect(launchFolderArg(argv, true)).toBe('/work/repo')
  })

  it('開発用の起動（electron . と Chromium の引数）では null', () => {
    const argv = ['/bin/Electron', '.', '--remote-debugging-port=9333', '--inspect=9334']
    expect(launchFolderArg(argv, true)).toBeNull()
  })

  it('Chromium の引数がフォルダの前後にあっても、フォルダを取り出す', () => {
    const argv = ['/bin/Electron', '/repo/out/launcher', '--no-sandbox', '/work/repo', '--x=1']
    expect(launchFolderArg(argv, true)).toBe('/work/repo')
  })

  it('入口を挟まない起動（defaultApp が false）では、1 番目からフォルダを探す', () => {
    expect(launchFolderArg(['/Applications/BrainCanvas', '/work/repo'], false)).toBe('/work/repo')
    expect(launchFolderArg(['/Applications/BrainCanvas'], false)).toBeNull()
  })
})

describe('readLaunchFolder', () => {
  it('あるフォルダなら絶対パスを返す', async () => {
    const argv = ['/bin/Electron', '/repo/out/launcher', sampleRepo]
    expect(await readLaunchFolder(argv, true)).toBe(sampleRepo)
  })

  it('ないパスやファイルなら null', async () => {
    const missing = ['/bin/Electron', '/repo/out/launcher', `${sampleRepo}/no-such-folder`]
    const file = ['/bin/Electron', '/repo/out/launcher', fileURLToPath(import.meta.url)]
    expect(await readLaunchFolder(missing, true)).toBeNull()
    expect(await readLaunchFolder(file, true)).toBeNull()
  })
})
