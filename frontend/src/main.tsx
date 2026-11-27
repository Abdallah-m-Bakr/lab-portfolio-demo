import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './theme/fonts';
import './theme/tokens.css';
import './styles/global.css';
import './styles/print.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Root container #root is missing in index.html');
}

createRoot(container).render(
  <StrictMode>
    <aside dir="auto" style={{textAlign:'center',padding:8,background:'#193c43',color:'#fff'}}>نسخة عرض ببيانات تجريبية للقراءة فقط · Read-only demo with fictional records</aside>
    <App />
  </StrictMode>,
);
