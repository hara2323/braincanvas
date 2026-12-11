import { app } from 'electron'

// 終え始めたか（時間切れと終わりが重なっても、出すのは 1 回だけ）
let finishing = false

/** コマンドの結果かわけを出してから、アプリを終える。結果は標準出力、わけは標準エラーに出す。
 * 出し終える前に終えると、パイプでは出力が欠けるため、書き終えるのを待つ */
export function finishCommand(code: number, error: string | null, output = ''): void {
  if (finishing) return
  finishing = true
  const stream = error === null ? process.stdout : process.stderr
  const text = error === null ? output : `braincanvas: ${error}\n`
  stream.write(text, () => app.exit(code))
}
