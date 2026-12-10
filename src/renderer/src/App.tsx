import BoardCanvas from './components/BoardCanvas'
import BoardList from './components/BoardList'

// メイン画面：左に盤面の一覧、右に盤面のキャンバス
function App(): React.JSX.Element {
  return (
    <div className="app">
      <BoardList />
      <main className="canvas-area">
        <BoardCanvas />
      </main>
    </div>
  )
}

export default App
