import { useCallback, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { AiAnalysisPage } from './pages/AiAnalysisPage';
import { RootCauseExplorerPage } from './pages/RootCauseExplorerPage';
import { HotspotMapPage } from './pages/HotspotMapPage';
import { PreventiveActionsPage } from './pages/PreventiveActionsPage';
import { ReportsPage } from './pages/ReportsPage';

export default function App() {
  const [refreshSignal, setRefreshSignal] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshSignal((prev) => prev + 1);
  }, []);

  return (
    <BrowserRouter>
      <Layout onAnalysisComplete={triggerRefresh}>
        <Routes>
          <Route path="/" element={<DashboardPage refreshSignal={refreshSignal} />} />
          <Route path="/complaints" element={<ComplaintsPage onMutated={triggerRefresh} />} />
          <Route
            path="/ai-analysis"
            element={<AiAnalysisPage refreshSignal={refreshSignal} onAnalysisComplete={triggerRefresh} />}
          />
          <Route
            path="/root-causes"
            element={<RootCauseExplorerPage refreshSignal={refreshSignal} onMutated={triggerRefresh} />}
          />
          <Route path="/hotspot-map" element={<HotspotMapPage refreshSignal={refreshSignal} />} />
          <Route
            path="/preventive-actions"
            element={<PreventiveActionsPage refreshSignal={refreshSignal} onMutated={triggerRefresh} />}
          />
          <Route
            path="/reports"
            element={<ReportsPage refreshSignal={refreshSignal} onDataUpdated={triggerRefresh} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
