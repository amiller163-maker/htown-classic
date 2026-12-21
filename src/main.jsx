import React from 'react'
import ReactDOM from 'react-dom/client'
import HerbtownClassic from './HerbtownClassic.jsx'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HerbtownClassic />
  </React.StrictMode>
)

// Service worker for push notifications (and home-screen install)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
