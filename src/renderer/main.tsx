import './main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import ShotView from './board-shot/ShotView'

// 盤面を撮る起動（braincanvas shot）では、撮るための画面を出す
const shot = new URLSearchParams(window.location.search).has('shot')

createRoot(document.getElementById('root')!).render(
  <StrictMode>{shot ? <ShotView /> : <App />}</StrictMode>
)
