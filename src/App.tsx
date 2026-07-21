import { Routes, Route } from 'react-router-dom';
import OverviewView from './views/OverviewView';
import CaptureView from './views/CaptureView';
import DetermineCostView from './views/DetermineCostView';
import CostDetailView from './views/CostDetailView';
import LedgerView from './views/LedgerView';
import SettingsView from './views/SettingsView';

export default function App() {
  return (
    <div className="app-shell">
      <Routes>
        <Route path="/" element={<OverviewView />} />
        <Route path="/capture" element={<CaptureView />} />
        <Route path="/determine" element={<DetermineCostView />} />
        <Route path="/cost/:id" element={<CostDetailView />} />
        <Route path="/ledger" element={<LedgerView />} />
        <Route path="/settings" element={<SettingsView />} />
      </Routes>
    </div>
  );
}
