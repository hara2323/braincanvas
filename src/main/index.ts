import { app, shell, BrowserWindow, dialog, ipcMain } from 'electron'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import type { ChosenFolder, CreatedBoard, OpenedFolder } from '../board/board-entry'
import { toBoardEdits, type EditResult } from '../board/board-edit'
import { createBoardFile, toBoardFolder } from './board-creator'
import { findBoards } from './board-search'
import { BoardSync, type ShownBoard } from './board-sync'
import { readCommandArgs, type CommandRequest } from './commands/command-args'
import { commandHelp } from './commands/command-help'
import { finishCommand } from './commands/command-output'
import { runEdit } from './commands/edit-command'
import { runOutline } from './commands/outline-command'
import { runShot } from './commands/shot-command'
import { launchFolderArg, readLaunchFolder } from './launch-folder'

// コマンドの起動（braincanvas shot など）か。コマンドの起動では窓を出さずに盤面を扱って終える
const commandArgs = readCommandArgs(process.argv, Boolean(process.defaultApp))
if (commandArgs !== null) {
  // 開いているアプリの保存先（OS ごとのアプリ用の場所）に触れないよう、一時フォルダの中のコマンド用の場所を使う。
  // Chromium は終えるときにもここへ書くので、起動ごとに分けると片付けられずに増える。コマンドの起動で 1 つを使い回す
  app.setPath('userData', join(tmpdir(), 'braincanvas-cli'))
}

// 今開いているフォルダで見つけた盤面。画面から読めるのはここにある盤面だけ
let knownBoardPaths = new Set<string>()
// 開いたフォルダ。盤面はこの中にだけ作る
let openedRoot: string | null = null
// フォルダを開こうとした回数。探している間に別のフォルダを開こうとしたかを見分ける
let openCount = 0
// 盤面ファイルの読み書きと見張り。外から変わったら画面に中身を送る
const boardSync = new BoardSync()

/** root を開き、その中の盤面の一覧を返す。探している間に別のフォルダを開こうとしたら null */
async function openRoot(root: string): Promise<OpenedFolder | null> {
  const count = ++openCount
  const boards = await findBoards(root)
  if (count !== openCount) return null
  knownBoardPaths = new Set(boards.map((board) => board.path))
  openedRoot = root
  return { root, boards }
}

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // 画面と preload を Chromium の sandbox に入れる。preload が読み込むのは electron だけ
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // 窓を閉じたら、盤面の見張りをやめる（Mac では窓を閉じてもアプリは残る）
  mainWindow.on('closed', () => boardSync.unwatchAll())

  // カードのリンクは新しい窓として来る。窓は開かず、http と https だけを外のブラウザで開く
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // アプリの画面から別のページへ移らないようにする。同じページの読み直しだけ通す
  mainWindow.webContents.on('will-navigate', (event) => {
    if (event.url !== mainWindow.webContents.getURL()) event.preventDefault()
  })

  void loadRenderer(mainWindow)
}

/** コマンドの起動で、窓を出さずに描く画面。shot は盤面を撮るための画面、measure はカードの高さを測る画面 */
type CommandView = 'shot' | 'measure'

/** 窓に画面を読み込む。view を渡すと、コマンドのための画面にする */
function loadRenderer(window: BrowserWindow, view?: CommandView): Promise<void> {
  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    return window.loadURL(process.env['ELECTRON_RENDERER_URL'] + (view ? `?${view}=1` : ''))
  }
  return window.loadFile(
    join(__dirname, '../renderer/index.html'),
    view ? { query: { [view]: '1' } } : {}
  )
}

/** コマンドのための窓を、出さずに作って返し、view の画面を読み込み始める（画面の外で描く。窓の大きさは画面の大きさに縛られない）。
 * 読み込めなかったときは、窓の did-fail-load で分かる */
function openCommandWindow(view: CommandView, width: number, height: number): BrowserWindow {
  const window = new BrowserWindow({
    width,
    height,
    show: false,
    useContentSize: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      offscreen: true
    }
  })
  // 描くだけなので、新しい窓もほかのページへ移ることも許さない
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  loadRenderer(window, view).catch(() => undefined)
  return window
}

/** コマンドを動かす。どのコマンドも、終えるときに結果かわけを出してアプリを終える */
function runCommand(request: CommandRequest): void {
  switch (request.command) {
    case 'shot':
      void runShot(request, (width, height) => openCommandWindow('shot', width, height))
      return
    case 'outline':
      void runOutline(request)
      return
    case 'edit':
      void runEdit(request, {
        measure: (width, height) => openCommandWindow('measure', width, height),
        shot: (width, height) => openCommandWindow('shot', width, height)
      })
      return
  }
}

/** 外のブラウザで開いてよい URL（http と https）か */
function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // コマンドの起動では、窓を出さずに盤面を扱って終える（Mac の Dock にも出さない）
  if (commandArgs !== null) {
    app.dock?.hide()
    if (!commandArgs.ok) {
      process.stderr.write(`braincanvas: ${commandArgs.error}\n`, () => app.exit(2))
      return
    }
    if ('help' in commandArgs) {
      finishCommand(0, null, commandHelp(commandArgs.help))
      return
    }
    runCommand(commandArgs.request)
    return
  }

  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // フォルダを選ぶ画面を出し、その中の盤面の一覧を返す。やめたら null
  ipcMain.handle('open-folder', async (event): Promise<OpenedFolder | null> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = { properties: ['openDirectory' as const] }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return openRoot(result.filePaths[0])
  })

  // コマンド（bin/braincanvas）から起動したときに渡されたフォルダを開き、その中の盤面の一覧を返す。
  // 渡されていなければ null
  ipcMain.handle('launch-folder', async (): Promise<OpenedFolder | null> => {
    const root = await readLaunchFolder(process.argv, Boolean(process.defaultApp))
    return root === null ? null : openRoot(root)
  })

  // 開いたフォルダの中を探し直し、盤面の一覧を作り直して返す（外で増えた・消えた盤面を一覧に出す）
  ipcMain.handle('reload-boards', async (): Promise<OpenedFolder> => {
    const root = openedRoot
    if (root === null) throw new Error('フォルダを開いていない')
    const boards = await findBoards(root)
    // 探している間に別のフォルダを開いたら、その一覧を上書きしない
    if (openedRoot !== root) throw new Error('読み直している間に別のフォルダを開いた')
    knownBoardPaths = new Set(boards.map((board) => board.path))
    return { root, boards }
  })

  // 盤面を置くフォルダを選ぶ画面を出す。current（開いたフォルダからの相対パス）から始める。やめたら null
  ipcMain.handle(
    'choose-board-folder',
    async (event, current: unknown): Promise<ChosenFolder | null> => {
      if (openedRoot === null) throw new Error('フォルダを開いていない')
      const window = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: '盤面を置くフォルダ',
        defaultPath: join(openedRoot, typeof current === 'string' ? current : ''),
        properties: ['openDirectory' as const, 'createDirectory' as const]
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || result.filePaths.length === 0) return null
      return toBoardFolder(openedRoot, result.filePaths[0])
    }
  )

  // 開いたフォルダの中の folder（相対パス）に、name の空の盤面を作り、一覧を読み直して返す
  ipcMain.handle(
    'create-board',
    async (_event, folder: unknown, name: unknown): Promise<CreatedBoard> => {
      const root = openedRoot
      if (root === null || typeof folder !== 'string' || typeof name !== 'string') {
        throw new Error('盤面を作れない')
      }
      const created = await createBoardFile(root, folder, name)
      if ('error' in created) return { ok: false, error: created.error }
      const boards = await findBoards(root)
      // リンクのフォルダの中など、一覧に出ない所にできたら消して断る
      if (!boards.some((board) => board.path === created.path)) {
        await rm(created.path)
        return {
          ok: false,
          error: 'このフォルダに作った盤面は一覧に出ないため、ここには作れません'
        }
      }
      knownBoardPaths = new Set(boards.map((board) => board.path))
      return { ok: true, opened: { root, boards }, path: created.path }
    }
  )

  // 一覧にある盤面ファイルの中身と、その番号、前に画面へ渡した中身から外で変わった分を元に戻す編集を返す
  ipcMain.handle('read-board', async (_event, path: unknown): Promise<ShownBoard> => {
    if (typeof path !== 'string' || !knownBoardPaths.has(path)) {
      throw new Error('一覧にない盤面は読めない')
    }
    return boardSync.read(path)
  })

  // 一覧にある盤面ファイルに、画面での編集を書き込み、それを元に戻す編集（取り消し用）を返す。
  // shown は画面が出していた中身の番号。なければ 0 とし、保存の結果をいつも画面に送る（同じに保つ側に倒す）
  ipcMain.handle(
    'edit-board',
    async (_event, path: unknown, edits: unknown, shown: unknown): Promise<EditResult> => {
      if (typeof path !== 'string' || !knownBoardPaths.has(path)) {
        throw new Error('一覧にない盤面には書けない')
      }
      return boardSync.edit(path, toBoardEdits(edits), typeof shown === 'number' ? shown : 0)
    }
  )

  // 一覧にある盤面ファイルを見張る。外から変わったら、頼んだ画面に 'board-changed' で
  // 中身（読めなければ null）とその番号、外からの変更を元に戻す編集を送る
  ipcMain.handle('watch-board', (event, path: unknown): void => {
    if (typeof path !== 'string' || !knownBoardPaths.has(path)) {
      throw new Error('一覧にない盤面は見張れない')
    }
    const sender = event.sender
    boardSync.watch(path, (text, shown, undo) => {
      if (!sender.isDestroyed()) sender.send('board-changed', path, text, shown, undo)
    })
  })

  // 盤面ファイルの見張りをやめる
  ipcMain.handle('unwatch-board', (_event, path: unknown): void => {
    if (typeof path === 'string') boardSync.unwatch(path)
  })

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// コマンドから起動したアプリは、Mac でも窓を閉じたら終わる。起動するたびに別のアプリとして動くため、
// 残ると Dock に並び続け、コマンドもビルドし直さなくなる
const launchedWithFolder =
  commandArgs === null && launchFolderArg(process.argv, Boolean(process.defaultApp)) !== null

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
// コマンドの起動は、終えるときに自分で終える
app.on('window-all-closed', () => {
  if (commandArgs !== null) return
  if (process.platform !== 'darwin' || launchedWithFolder) {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
