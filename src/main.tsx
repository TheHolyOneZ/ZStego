import '@fontsource-variable/geologica/full.css';
import '@fontsource-variable/spline-sans-mono/wght.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';
import './styles/stage.css';
import './styles/pages.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './motion/gsap';
import { startSettings } from './store/settings';

startSettings();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
