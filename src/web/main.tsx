import { createRoot } from 'react-dom/client';
import { App } from './App';
import {ConfigPage} from './components/ConfigPage';
import './styles/app.css';

createRoot(document.getElementById('root')!).render(window.location.pathname.replace(/\/+$/,'')==='/dados-config'?<ConfigPage/>:<App/>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(() => {});
  });
}
