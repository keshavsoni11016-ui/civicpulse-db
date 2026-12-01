import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BrainCircuit,
  ClipboardCheck,
  FileBarChart2,
  GitBranch,
  LayoutDashboard,
  MapPin,
  Menu,
  MessageSquareWarning,
  X,
} from 'lucide-react';
import { api } from '../services/api';

interface LayoutProps {
  children: React.ReactNode;
  onAnalysisComplete?: () => void;
}

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/complaints', label: 'Complaints', icon: MessageSquareWarning },
  { to: '/ai-analysis', label: 'AI Analysis', icon: BrainCircuit },
  { to: '/root-causes', label: 'Root Cause Explorer', icon: GitBranch },
  { to: '/hotspot-map', label: 'Hotspot Map', icon: MapPin },
  { to: '/preventive-actions', label: 'Preventive Actions', icon: ClipboardCheck },
  { to: '/reports', label: 'Reports', icon: FileBarChart2 },
];

const PAGE_TITLES: Record<string, string> = {
  '/': 'Operations Dashboard',
  '/complaints': 'Grievance Registry',
  '/ai-analysis': 'AI Clustering & Similarity',
  '/root-causes': 'Root Cause Explorer',
  '/hotspot-map': 'Geospatial Hotspot Map',
  '/preventive-actions': 'Preventive Actions & Work Orders',
  '/reports': 'Analytics & CSV Reports',
};

export function Layout({ children, onAnalysisComplete }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [runningAi, setRunningAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const currentTitle = PAGE_TITLES[location.pathname] || 'CivicPulse AI';

  async function handleQuickAnalyze() {
    setRunningAi(true);
    setAiError(null);
    try {
      await api.runAnalysis();
      if (onAnalysisComplete) onAnalysisComplete();
      if (location.pathname !== '/ai-analysis') {
        navigate('/ai-analysis');
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setRunningAi(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#08101E] text-slate-100 flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-slate-800/90 bg-[#0B1526] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-400">
              <Activity className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold tracking-tight text-white truncate">CivicPulse AI</div>
              <div className="text-[11px] text-slate-400 leading-tight truncate">Nivaran Intelligence</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-600/15 text-blue-400 border border-blue-500/25'
                      : 'text-slate-300 border border-transparent hover:bg-slate-800/60 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 px-5 py-4">
          <p className="text-xs font-medium text-slate-300">CivicPulse AI</p>
          <p className="mt-0.5 text-[11px] text-slate-400 leading-relaxed">
            From Complaints to Preventive Intelligence.
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-800/80 bg-[#08101E]/95 backdrop-blur-sm px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-800 bg-[#0F192D] p-2 text-slate-300 hover:text-white lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>CivicPulse AI</span>
                <span aria-hidden="true">/</span>
                <span className="text-slate-200 font-medium truncate">{currentTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {aiError && <span className="hidden md:inline text-xs text-red-400">{aiError}</span>}
            <button
              type="button"
              onClick={handleQuickAnalyze}
              disabled={runningAi}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <BrainCircuit className="h-4 w-4" />
              {runningAi ? 'Running Analysis...' : 'Analyze Complaints'}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
