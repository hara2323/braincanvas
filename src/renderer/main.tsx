import './main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import ShotView from './board-shot/ShotView'
import MeasureView from './card-measure/MeasureView'

// コマンドの起動では、窓を出さない画面を出す。盤面を撮る（braincanvas shot）ときは撮るための画面、
// 盤面に操作を当てる（braincanvas edit）ときはカードの高さを測る画面
const params = new URLSearchParams(window.location.search)
const view = params.has('shot') ? <ShotView /> : params.has('measure') ? <MeasureView /> : <App />

createRoot(document.getElementById('root')!).render(<StrictMode>{view}</StrictMode>)
