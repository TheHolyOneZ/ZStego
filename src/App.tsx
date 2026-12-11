import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Rail } from './components/Rail';
import { Titlebar } from './components/Titlebar';
import { AnalyzePage } from './pages/AnalyzePage';
import { DecodePage } from './pages/DecodePage';
import { EncodePage } from './pages/EncodePage';
import { SettingsPage } from './pages/SettingsPage';
import { TestBenchPage } from './pages/TestBenchPage';
import { Toasts } from './ui/Toast';

export default function App() {
  return (
    <HashRouter>
      <div className="app">
        <Titlebar />
        <Rail />
        <main className="sheet">
          <Routes>
            <Route path="/" element={<Navigate to="/encode" replace />} />
            <Route path="/encode" element={<EncodePage />} />
            <Route path="/decode" element={<DecodePage />} />
            <Route path="/analyze" element={<AnalyzePage />} />
            <Route path="/bench" element={<TestBenchPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/encode" replace />} />
          </Routes>
        </main>
        <Toasts />
      </div>
    </HashRouter>
  );
}
