import { describe, expect, it } from 'vitest'
import { toggleTask } from '../src/renderer/board-elements/task-toggle'

describe('toggleTask', () => {
  const text = '- [ ] one\n- [x] two\n- [X] three'

  it('チェックのない項目にチェックを入れる', () => {
    expect(toggleTask(text, 0)).toBe('- [x] one\n- [x] two\n- [X] three')
  })

  it('チェックのある項目（x と X）のチェックを外す', () => {
    expect(toggleTask(text, text.indexOf('- [x]'))).toBe('- [ ] one\n- [ ] two\n- [X] three')
    expect(toggleTask(text, text.indexOf('- [X]'))).toBe('- [ ] one\n- [x] two\n- [ ] three')
  })

  it('番号付きのリストと * + の印も扱う', () => {
    expect(toggleTask('1. [ ] a', 0)).toBe('1. [x] a')
    expect(toggleTask('2) [x] a', 0)).toBe('2) [ ] a')
    expect(toggleTask('* [ ] a', 0)).toBe('* [x] a')
    expect(toggleTask('+ [ ] a', 0)).toBe('+ [x] a')
  })

  it('入れ子の項目は、その項目の印の位置から切り替える', () => {
    const nested = '- [ ] parent\n    - [ ] child'
    expect(toggleTask(nested, nested.indexOf('- [ ] child'))).toBe('- [ ] parent\n    - [x] child')
  })

  it('チェックリストの項目でなければ null', () => {
    expect(toggleTask('- plain', 0)).toBeNull()
    expect(toggleTask('- [ ] a', 2)).toBeNull()
    expect(toggleTask('- [y] a', 0)).toBeNull()
  })
})
