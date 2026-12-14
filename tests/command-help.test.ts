import { describe, expect, it } from 'vitest'
import { ALIGN_MODES } from '../src/board/align-nodes'
import { ARROWS, LAYOUT_FLOWS, OP_FIELDS, SIDES, readEditOps } from '../src/board/edit-ops'
import { FLAG_OPTIONS, VALUE_OPTIONS, type CommandName } from '../src/main/commands/command-args'
import { commandHelp } from '../src/main/commands/command-help'

const COMMANDS: CommandName[] = ['shot', 'outline', 'edit']

// 位置の項目。edit の操作の表では、まとめて「位置」と書く
const POSITION_FIELDS = ['at', ...SIDES]

/** edit の書き方のうち、見出し（行頭）から次の空の行までの行 */
function section(help: string, heading: string): string[] {
  const lines = help.split('\n')
  const start = lines.findIndex((line) => line.startsWith(heading))
  expect(start).toBeGreaterThanOrEqual(0)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => line.trim() === '')
  return end < 0 ? rest : rest.slice(0, end)
}

describe('commandHelp', () => {
  it('どのコマンドも、使い方の行と、そのコマンドのオプションを全部出す', () => {
    for (const name of COMMANDS) {
      const help = commandHelp(name)
      expect(help.startsWith(`使い方: braincanvas ${name} <盤面ファイル>`)).toBe(true)
      for (const option of [...VALUE_OPTIONS[name], ...FLAG_OPTIONS[name]]) {
        expect(help, `${name} の ${option}`).toContain(`  ${option}  `)
      }
    }
  })

  it('edit の操作の表は、読める操作と項目にちょうど合う', () => {
    const rows = section(commandHelp('edit'), '操作（')
    const fieldsByOp = new Map<string, string[]>()
    for (const row of rows) {
      const match = /^ {2}(\w+)\s+(.+?)\s{2,}\S/.exec(row)
      expect(match, row).not.toBeNull()
      const [, op, fields] = match ?? []
      const names = fields
        .split(', ')
        .map((field) => field.replace(/\?$/, ''))
        .flatMap((field) => (field === '位置' ? POSITION_FIELDS : [field]))
      fieldsByOp.set(op, names)
    }
    expect([...fieldsByOp.keys()].sort()).toEqual(Object.keys(OP_FIELDS).sort())
    for (const [op, fields] of Object.entries(OP_FIELDS)) {
      expect(fieldsByOp.get(op)?.sort(), op).toEqual([...fields].sort())
    }
  })

  it('edit の書き方に、位置の書き方・矢印の値・並べ方の向き・揃え方が全部ある', () => {
    const help = commandHelp('edit')
    const values = [...POSITION_FIELDS, 'start', 'end', ...ARROWS, ...LAYOUT_FLOWS, ...ALIGN_MODES]
    for (const value of values) {
      expect(help, value).toContain(`"${value}"`)
    }
  })

  it('edit の例は、そのまま操作として読める', () => {
    const help = commandHelp('edit')
    const lines = help.split('\n')
    const start = lines.findIndex(
      (line) => line.includes("<<'EOF'") && line.includes('braincanvas')
    )
    const end = lines.findIndex((line, index) => index > start && line.trim() === 'EOF')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    const source = lines.slice(start + 1, end).join('\n')
    const result = readEditOps(source)
    expect(result.ok, result.ok ? '' : result.error).toBe(true)
    expect(result.ok && result.ops.length).toBe(3)
  })
})
