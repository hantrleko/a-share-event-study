import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ShareReportPage } from './pages/ShareReportPage';
import { WorkspacePage } from './pages/WorkspacePage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<WorkspacePage />} />
        <Route path="/r/:slug" element={<ShareReportPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
