// `braincanvas edit` の結果を文にする。Claude が outline を読み直さずに、何が変わり、作ったものの id が何かを知るため。
// 出すもの：書いたか、変えたものの数、作ったもの（id と key）、触った所の outline、新しくできた置き方の崩れ

import type { Board } from './board-model'
import { describeProblem, formatOutline, problemCounts, problemKey } from './board-outline'
import { findLayoutProblems } from './board-tree'
import type { CreatedItem, EditPlan } from './edit-plan'

/** 書いたか。dry-run は書かずに結果だけ、unchanged は変わるものがなく書いていない */
export type EditOutcome = 'written' | 'dry-run' | 'unchanged'

const INDENT = '  '

const OUTCOME_LINES: Record<EditOutcome, string> = {
  written: '書きました',
  'dry-run': '書いていません（--dry-run）。書くと次のようになります',
  unchanged: '変わるものがないため、書いていません'
}

/** 結果の文。before は当てる前、after は当てた後の盤面 */
export function formatEditReport(
  before: Board,
  after: Board,
  plan: EditPlan,
  outcome: EditOutcome
): string {
  const out = [OUTCOME_LINES[outcome]]
  const summary = summarize(plan)
  if (summary !== '') out.push(`変えたもの：${summary}`)
  if (plan.created.length > 0) {
    out.push('作ったもの')
    for (const item of plan.created) out.push(INDENT + describeCreated(item))
  }
  if (plan.touched.size > 0) {
    const outline = formatOutline(after, { focus: plan.touched, checks: false })
    if (outline.ok) out.push(outline.text.trimEnd())
  }
  out.push(...checkLines(before, after))
  return out.join('\n') + '\n'
}

/** 変えたものの数（0 のものは出さない） */
function summarize(plan: EditPlan): string {
  const { counts, created } = plan
  const made = (kind: CreatedItem['kind']): number =>
    created.filter((item) => item.kind === kind).length
  const parts: [string, number][] = [
    ['足したカード', made('card')],
    ['足した枠', made('frame')],
    ['足した線', made('line')],
    ['移したもの', counts.moved],
    ['消したカード', counts.deletedCards],
    ['消した枠', counts.deletedFrames],
    ['消した線', counts.deletedLines],
    ['文を変えたカード', counts.texts],
    ['色を変えたもの', counts.colors],
    ['名前を変えた枠', counts.renames],
    ['ずらしたか大きさを合わせたもの', counts.reflowed]
  ]
  return parts
    .filter(([, count]) => count > 0)
    .map(([name, count]) => `${name} ${count}`)
    .join('・')
}

/** 作ったもの 1 つを 1 行で：id、種類と名前、key */
function describeCreated(item: CreatedItem): string {
  const name =
    item.kind === 'card'
      ? `カード「${item.name}」`
      : item.kind === 'line'
        ? `線 ${item.name}`
        : item.name
  return `${item.id}  ${name}${item.key === undefined ? '' : `  key: ${item.key}`}`
}

/** 当てた後の盤面全体の点検。当てる前からあった崩れは数だけ出す */
function checkLines(before: Board, after: Board): string[] {
  const old = new Set(findLayoutProblems(before).map(problemKey))
  const problems = findLayoutProblems(after)
  const added = problems.filter((problem) => !old.has(problemKey(problem)))
  const kept = problems.length - added.length
  const note = kept > 0 ? `（前からの崩れ ${kept} は outline の点検で見られます）` : ''
  if (added.length === 0) return [`点検：新しい崩れはありません${note}`]
  return [
    `点検：新しい崩れ ${added.length}（${problemCounts(added)}）${note}`,
    ...added.map((problem) => INDENT + describeProblem(problem))
  ]
}
