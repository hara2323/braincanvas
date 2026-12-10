// 左の盤面の一覧。今は仮の名前を並べるだけ（本物の盤面は次のステップで出す）
const PLACEHOLDER_BOARDS = ['仮の盤面 1', '仮の盤面 2', '仮の盤面 3']

function BoardList(): React.JSX.Element {
  return (
    <aside className="board-list">
      <h2 className="board-list-title">盤面</h2>
      <ul>
        {PLACEHOLDER_BOARDS.map((name) => (
          <li key={name} className="board-list-item">
            {name}
          </li>
        ))}
      </ul>
    </aside>
  )
}

export default BoardList
