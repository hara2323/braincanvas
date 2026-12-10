// 盤面ファイル（JSON Canvas 1.0）の読み込み。今は表示に要るものだけを読み、細かい確かめは後で足す

import type { Board, BoardNode } from './board-model'

type JsonObject = Record<string, unknown>

/** 盤面ファイルの文字列を盤面にする。JSON として読めなければ例外を投げる */
export function parseBoard(source: string): Board {
  const json: unknown = JSON.parse(source)
  const nodes = isObject(json) && Array.isArray(json.nodes) ? json.nodes : []
  return { nodes: nodes.flatMap(toNode) }
}

/** 今扱うのはカード（text）だけ。それ以外の種類はまだ読まない */
function toNode(value: unknown): BoardNode[] {
  if (!isObject(value) || value.type !== 'text') return []
  return [
    {
      id: String(value.id),
      type: 'text',
      text: typeof value.text === 'string' ? value.text : '',
      x: toNumber(value.x, 0),
      y: toNumber(value.y, 0),
      width: toNumber(value.width, 250),
      height: toNumber(value.height, 120)
    }
  ]
}

function toNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
