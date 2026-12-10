// 盤面を出す画面（1 つか左右 2 つ）とタブの決まり。画面の部品からは切り離した、状態を変えるだけの関数

/** 1 つの画面のタブ */
export interface Pane {
  /** 開いている盤面ファイルのパス（タブの並び順） */
  tabs: string[]
  /** 表に出しているタブ。タブがなければ null */
  current: string | null
}

/** 画面の並び（1 つか左右 2 つ）と、使っている画面 */
export interface PaneLayout {
  panes: Pane[]
  /** 使っている画面の番号（最後に押した方。一覧で押した盤面はここに開く） */
  active: number
}

const EMPTY_PANE: Pane = { tabs: [], current: null }

/** タブのない画面 1 つ（フォルダを開いたときなど） */
export const EMPTY_LAYOUT: PaneLayout = { panes: [EMPTY_PANE], active: 0 }

/** 使っている画面の表のタブの盤面。なければ null */
export function activeBoard(layout: PaneLayout): string | null {
  return layout.panes[layout.active]?.current ?? null
}

/** pane から path のタブを除く。表のタブを除いたら、右隣（なければ左隣）を表にする */
function withoutTab(pane: Pane, path: string): Pane {
  const index = pane.tabs.indexOf(path)
  if (index < 0) return pane
  const tabs = pane.tabs.filter((tab) => tab !== path)
  const current =
    pane.current === path ? (tabs[Math.min(index, tabs.length - 1)] ?? null) : pane.current
  return { tabs, current }
}

/** pane の表のタブのすぐ右に path のタブを足し、表にする */
function withTab(pane: Pane, path: string): Pane {
  const at = pane.current === null ? pane.tabs.length : pane.tabs.indexOf(pane.current) + 1
  return { tabs: [...pane.tabs.slice(0, at), path, ...pane.tabs.slice(at)], current: path }
}

/** 操作の後の画面を並べる。2 つあるとき、この操作でタブがなくなった画面は閉じ、残った方を使う。
 * 分けたばかりの空の画面のように、前からタブのない画面は閉じない */
function settle(before: PaneLayout, panes: Pane[], active: number): PaneLayout {
  if (panes.length < 2) return { panes, active }
  const emptied = panes.map((pane, i) => pane.tabs.length === 0 && before.panes[i].tabs.length > 0)
  const kept = panes.filter((_pane, i) => !emptied[i])
  if (kept.length === panes.length) return { panes, active }
  if (kept.length === 0) return EMPTY_LAYOUT
  return { panes: kept, active: 0 }
}

/** 一覧で押した盤面を、使っている画面に開く。その画面にタブがあれば表にする。
 * もう一方の画面で開いていれば、使っている画面へタブを移す（同じ盤面を両方に出さない） */
export function openBoard(layout: PaneLayout, path: string): PaneLayout {
  const panes = layout.panes.map((pane, i) => {
    if (i !== layout.active) return withoutTab(pane, path)
    return pane.tabs.includes(path) ? { ...pane, current: path } : withTab(pane, path)
  })
  return settle(layout, panes, layout.active)
}

/** 画面 paneIndex のタブ path を表にし、その画面を使う */
export function selectTab(layout: PaneLayout, paneIndex: number, path: string): PaneLayout {
  const panes = layout.panes.map((pane, i) =>
    i === paneIndex && pane.tabs.includes(path) ? { ...pane, current: path } : pane
  )
  return { panes, active: paneIndex }
}

/** 画面 paneIndex のタブ path を閉じる。2 画面のとき、最後のタブを閉じた画面も閉じる */
export function closeTab(layout: PaneLayout, paneIndex: number, path: string): PaneLayout {
  const panes = layout.panes.map((pane, i) => (i === paneIndex ? withoutTab(pane, path) : pane))
  return settle(layout, panes, layout.active)
}

/** 画面 paneIndex を使う（その画面の中を押したとき） */
export function focusPane(layout: PaneLayout, paneIndex: number): PaneLayout {
  return paneIndex === layout.active || paneIndex >= layout.panes.length
    ? layout
    : { ...layout, active: paneIndex }
}

/** 右に空の画面を作り、そちらを使う。もう 2 つあれば何もしない */
export function splitPane(layout: PaneLayout): PaneLayout {
  if (layout.panes.length >= 2) return layout
  return { panes: [...layout.panes, EMPTY_PANE], active: layout.panes.length }
}

/** 画面 paneIndex を閉じ、そのタブはもう一方の画面の後ろへ移す。1 画面なら何もしない */
export function closePane(layout: PaneLayout, paneIndex: number): PaneLayout {
  if (layout.panes.length < 2) return layout
  const closing = layout.panes[paneIndex]
  const other = layout.panes[1 - paneIndex]
  const pane: Pane = {
    tabs: [...other.tabs, ...closing.tabs],
    current: other.current ?? closing.current
  }
  return { panes: [pane], active: 0 }
}

/** タブ path を画面 to へ移して表にし、そちらを使う（タブのドラッグ）。
 * to が今の画面の数（1 画面のときの 1）なら、右に画面を作って移す。ただしタブが 1 つだけなら分けない。
 * 同じ画面や、ない画面へは移さない */
export function moveTab(layout: PaneLayout, path: string, to: number): PaneLayout {
  const from = layout.panes.findIndex((pane) => pane.tabs.includes(path))
  if (from < 0 || from === to) return layout
  if (to === layout.panes.length && layout.panes[from].tabs.length < 2) return layout
  const target = to === layout.panes.length ? splitPane(layout) : focusPane(layout, to)
  // 分けられなかった（もう 2 画面）か、ない画面のときは、使う画面が to にならない
  if (target.active !== to) return layout
  return openBoard(target, path)
}

/** paths にない盤面（一覧を読み直して消えていた盤面）のタブを閉じる */
export function keepBoards(layout: PaneLayout, paths: ReadonlySet<string>): PaneLayout {
  const panes = layout.panes.map((pane) =>
    pane.tabs.reduce((kept, tab) => (paths.has(tab) ? kept : withoutTab(kept, tab)), pane)
  )
  return settle(layout, panes, layout.active)
}
