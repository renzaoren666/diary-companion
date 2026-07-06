import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// 启动时从 localStorage 读取显示偏好，应用到根元素，避免样式闪烁
const root = document.documentElement
const fontScale = localStorage.getItem('diary-font-scale')
const uiScale = localStorage.getItem('diary-ui-scale')
if (fontScale) root.style.setProperty('--font-scale', fontScale)
if (uiScale) root.style.setProperty('--ui-scale', uiScale)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
