import { describe, expect, it } from 'vitest'
import { readEditOps } from '../src/board/edit-ops'

describe('readEditOps', () => {
  it('JSON Lines・JSON の配列・オブジェクト 1 つのどれでも読む', () => {
    const lines = [
      '{"op": "frame", "label": "高い", "in": "入力", "key": "high"}',
      '',
      '{"op": "put", "in": "high", "items": ["c1", {"text": "## 新しい", "color": "4", "key": "n"}], "after": "c0"}'
    ].join('\n')
    expect(readEditOps(lines)).toEqual({
      ok: true,
      ops: [
        { op: 'frame', label: '高い', in: '入力', position: { at: 'end' }, key: 'high' },
        {
          op: 'put',
          in: 'high',
          items: ['c1', { text: '## 新しい', color: '4', key: 'n' }],
          position: { side: 'after', ref: 'c0' }
        }
      ]
    })
    expect(
      readEditOps('{"op": "frame", "leftOf": "f"}\n{"op": "put", "items": ["c"], "above": "d"}')
    ).toEqual({
      ok: true,
      ops: [
        { op: 'frame', position: { side: 'leftOf', ref: 'f' } },
        { op: 'put', items: ['c'], position: { side: 'above', ref: 'd' } }
      ]
    })
    expect(readEditOps('[{"op": "rename", "id": "f", "label": ""}]')).toEqual({
      ok: true,
      ops: [{ op: 'rename', id: 'f', label: '' }]
    })
    expect(readEditOps('{\n  "op": "color",\n  "id": "c",\n  "color": null\n}')).toEqual({
      ok: true,
      ops: [{ op: 'color', id: 'c', color: null }]
    })
  })

  it('既定の値を入れる：場所は末尾、delete の contents は false、線の矢印は終わりの端', () => {
    expect(
      readEditOps(
        [
          '{"op": "put", "items": ["c"], "at": "start"}',
          '{"op": "delete", "id": "c", "was": "## A"}',
          '{"op": "line", "from": "a", "to": "b", "label": "答える"}',
          '{"op": "text", "id": "c", "was": "## A", "text": "## B"}'
        ].join('\n')
      )
    ).toEqual({
      ok: true,
      ops: [
        { op: 'put', items: ['c'], position: { at: 'start' } },
        { op: 'delete', id: 'c', was: '## A', contents: false },
        { op: 'line', from: 'a', to: 'b', label: '答える', arrow: 'to' },
        { op: 'text', id: 'c', was: '## A', text: '## B' }
      ]
    })
  })

  it('読めないものは、何番目の操作か・何行目かを添えて止める', () => {
    const error = (source: string): string | undefined => {
      const result = readEditOps(source)
      return result.ok ? undefined : result.error
    }
    expect(error('')).toBe('操作がありません')
    expect(error('{"op": "put", "items": ["c"]}\n{"op": ')).toMatch(
      /^2 行目が JSON として読めません（/
    )
    expect(error('[{"op": "put"')).toBe('操作の配列が JSON として読めません')
    expect(error('{"op": "move", "id": "c"}')).toBe(
      '1 番目の操作：op は frame・put・delete・text・color・rename・line・layout・resize・align のどれかにしてください'
    )
    expect(error('{"op": "put", "into": "f", "items": ["c"]}')).toBe(
      '1 番目の操作：put には書けない項目があります：into'
    )
    expect(error('{"op": "put", "items": []}')).toBe(
      '1 番目の操作：items は 1 つ以上の要素の配列にしてください'
    )
    expect(error('{"op": "put", "items": [{"txt": "a"}]}')).toBe(
      '1 番目の操作：items の 1 番目の新しいカードに書けない項目があります：txt'
    )
    expect(error('{"op": "put", "items": [{"text": "a", "color": "red"}]}')).toBe(
      '1 番目の操作：items の 1 番目：color は "1"〜"6" か "#rrggbb" にしてください'
    )
    expect(error('{"op": "put", "items": ["c"], "at": "start", "after": "d"}')).toBe(
      '1 番目の操作：at・after・before・above・below・leftOf・rightOf は 1 つだけ書いてください：at、after'
    )
    expect(error('{"op": "text", "id": "c", "text": "## B"}')).toBe(
      '1 番目の操作：was がありません'
    )
    expect(error('{"op": "color", "id": "c"}')).toBe(
      '1 番目の操作：color がありません（色を消すときは null）'
    )
    expect(error('{"op": "delete", "id": " "}')).toBe('1 番目の操作：id が空です')
    expect(error('{"op": "delete", "id": "c", "contents": "yes"}')).toBe(
      '1 番目の操作：contents は true か false にしてください'
    )
    expect(error('{"op": "line", "from": "a", "to": "b", "arrow": "left"}')).toBe(
      '1 番目の操作：arrow は to・from・both・none のどれかにしてください'
    )
    expect(error('[1]')).toBe('1 番目の操作：オブジェクトではありません')
  })

  it('layout：書いた項目だけを持ち、間隔と余白は整数に丸める', () => {
    expect(
      readEditOps(
        '{"op": "layout", "id": "f", "flow": "row", "gap": 20.4, "padding": 0, "stretch": true}\n' +
          '{"op": "layout", "id": "g"}\n' +
          '{"op": "layout", "id": "h", "flow": "free"}\n' +
          '{"op": "layout", "id": "i", "flow": "grid", "columns": 3}\n' +
          '{"op": "layout", "id": "j", "flow": "stacks", "columns": 2}'
      )
    ).toEqual({
      ok: true,
      ops: [
        { op: 'layout', id: 'f', flow: 'row', gap: 20, padding: 0, stretch: true },
        { op: 'layout', id: 'g' },
        { op: 'layout', id: 'h', flow: 'free' },
        { op: 'layout', id: 'i', flow: 'grid', columns: 3 },
        { op: 'layout', id: 'j', flow: 'stacks', columns: 2 }
      ]
    })
  })

  it('resize：width か height の少なくとも一方を読む', () => {
    expect(readEditOps('{"op": "resize", "id": "c", "width": 300.2}')).toEqual({
      ok: true,
      ops: [{ op: 'resize', id: 'c', width: 300 }]
    })
    expect(readEditOps('{"op": "resize", "id": "c"}')).toEqual({
      ok: false,
      error: '1 番目の操作：width か height を書いてください'
    })
  })

  it('align：items と to を読む。to がない・知らない揃え方・数が足りないものは止める', () => {
    expect(readEditOps('{"op": "align", "items": ["a", "b"], "to": "top"}')).toEqual({
      ok: true,
      ops: [{ op: 'align', items: ['a', 'b'], to: 'top' }]
    })
    const error = (source: string): string | undefined => {
      const result = readEditOps(source)
      return result.ok ? undefined : result.error
    }
    expect(error('{"op": "align", "items": ["a", "b"]}')).toBe('1 番目の操作：to がありません')
    expect(error('{"op": "align", "items": ["a", "b"], "to": "middle"}')).toMatch(
      /^1 番目の操作：to は "left"・"center-x"・.+ のどれかにしてください$/
    )
    expect(error('{"op": "align", "items": ["a"], "to": "left"}')).toBe(
      '1 番目の操作：left で揃えるには、items を 2 つ以上書いてください'
    )
    expect(error('{"op": "align", "items": ["a", "b"], "to": "distribute-y"}')).toBe(
      '1 番目の操作：distribute-y で揃えるには、items を 3 つ以上書いてください'
    )
    expect(error('{"op": "align", "items": ["a", 1], "to": "left"}')).toBe(
      '1 番目の操作：items の 2 番目は、今あるものを指す文字にしてください'
    )
  })

  it('layout：読めない値と、自由な置き方に間隔などを添えたものは止める', () => {
    const error = (source: string): string | undefined => {
      const result = readEditOps(source)
      return result.ok ? undefined : result.error
    }
    expect(error('{"op": "layout", "id": "f", "flow": "table"}')).toBe(
      '1 番目の操作：flow は "column"・"row"・"grid"・"stacks"・"free" のどれかにしてください'
    )
    expect(error('{"op": "layout", "id": "f", "flow": "grid", "columns": 0}')).toBe(
      '1 番目の操作：columns は 1 以上の整数にしてください'
    )
    expect(error('{"op": "layout", "id": "f", "flow": "row", "columns": 2}')).toBe(
      '1 番目の操作：columns は flow が "grid"（格子）か "stacks"（列ごとに積む）のときだけ書けます'
    )
    expect(error('{"op": "layout", "id": "f", "gap": -1}')).toBe(
      '1 番目の操作：gap は 0 以上の数にしてください'
    )
    expect(error('{"op": "layout", "id": "f", "stretch": "yes"}')).toBe(
      '1 番目の操作：stretch は true か false にしてください'
    )
    expect(error('{"op": "layout", "id": "f", "flow": "free", "stretch": false}')).toBe(
      '1 番目の操作：flow が "free" のときは columns・gap・padding・stretch を書けません（自由な置き方は並べ直さないため）'
    )
  })
})
