import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { findBoards } from '../src/main/board-search'

const sampleRepo = fileURLToPath(new URL('./fixtures/sample-repo', import.meta.url))

describe('findBoards', () => {
  it('入れ子の置き場所も含めて、.canvas だけを見つける', async () => {
    const boards = await findBoards(sampleRepo)
    const found = boards.map((board) => `${board.folder}|${board.name}`).sort()
    expect(found).toEqual(['docs/design|api', '|ideas', '|overview'])
  })
})
