import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  ClipboardCheck,
  GitMerge,
  Layers,
  MapPin,
  RefreshCw,
  Repeat,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import type { DashboardSummary } from '../types';
import { DatasetBanner } from '../components/DatasetBanner';
import { StatusTag } from '../components/StatusTag';

interface DashboardPageProps {
  refreshSignal: number;
}

const DATE_RANGES = [
  { key: 'all', label: 'All Time' },
  { key: '30', label: '30d' },
  { key: '14', label: '14d' },
  { key: '7', label: '7d' },
];

export function DashboardPage({ refreshSignal }: DashboardPageProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [daysFilter, setDaysFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboardSummary({ days: daysFilter, department: deptFilter });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard summary.');
    } finally {
      setLoading(false);
    }
  }, [daysFilter, deptFilter]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary, refreshSignal]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-80 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          <div className="h-80 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6">
        <h2 className="text-base font-semibold text-rose-200">Unable to load dashboard</h2>
        <p className="mt-1 text-sm text-rose-300">{error}</p>
        <button
          type="button"
          onClick={loadSummary}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const highRiskAreas = data.high_risk_areas || [];
  const wardDist = data.ward_distribution || [];
  const priorityAlerts = data.priority_alerts || [];
  const recentActivity = data.recent_activity || [];
  const latestInsights = data.latest_ai_insights || [];
  const departmentsList = data.departments_list || data.department_wise.map((d) => d.department);

  const repeatPct =
    data.repeat_complaint_pct ??
    (data.total_complaints > 0 ? Math.round((data.recurring_complaints / data.total_complaints) * 1000) / 10 : 0);

  const resolutionPct =
    data.total_complaints > 0 ? Math.round((data.resolved_complaints / data.total_complaints) * 100) : 0;

  const kpis = [
    {
      label: 'Total Complaints',
      value: data.total_complaints.toLocaleString(),
      icon: Layers,
      accent: 'text-blue-400',
      sub: `${data.resolved_complaints.toLocaleString()} resolved (${resolutionPct}%) · ${data.pending_complaints.toLocaleString()} open`,
      onClick: () => navigate('/complaints'),
    },
    {
      label: 'Repeat Complaint Share',
      value: `${repeatPct}%`,
      icon: Repeat,
      accent: 'text-rose-400',
      sub: `${data.recurring_complaints.toLocaleString()} recurring tickets flagged`,
      onClick: () => navigate('/complaints?recurring=true'),
    },
    {
      label: 'Detected Clusters',
      value: data.ai_clusters.toLocaleString(),
      icon: BrainCircuit,
      accent: 'text-sky-400',
      sub: 'TF-IDF + spatial-temporal DBSCAN',
      onClick: () => navigate('/ai-analysis'),
    },
    {
      label: 'Cross-Dept Correlations',
      value: (data.cross_department_correlations ?? 0).toLocaleString(),
      icon: GitMerge,
      accent: 'text-indigo-300',
      sub: 'Multi-department utility overlaps',
      onClick: () => navigate('/ai-analysis'),
    },
    {
      label: 'High-Risk Locations',
      value: (data.high_risk_count ?? highRiskAreas.filter((a) => a.risk_level === 'High').length).toLocaleString(),
      icon: MapPin,
      accent: 'text-rose-300',
      sub: 'Wards above repeat risk threshold',
      onClick: () => navigate('/hotspot-map'),
    },
    {
      label: 'Root-Cause Alerts',
      value: data.root_cause_alerts.toLocaleString(),
      icon: AlertCircle,
      accent: 'text-amber-300',
      sub: 'Hypotheses awaiting human verify',
      onClick: () => navigate('/root-causes'),
    },
    {
      label: 'Preventive Actions',
      value: `${data.prevention_impact?.approved_preventive_actions ?? 0}/${
        data.prevention_impact?.preventive_actions_total ?? 0
      }`,
      icon: ClipboardCheck,
      accent: 'text-emerald-400',
      sub: 'Approved vs. proposed plans',
      onClick: () => navigate('/preventive-actions'),
    },
    {
      label: 'Open Work Orders',
      value: data.open_work_orders.toLocaleString(),
      icon: Wrench,
      accent: 'text-blue-300',
      sub: `${data.prevention_impact?.completed_work_orders ?? 0} verified completions`,
      onClick: () => navigate('/preventive-actions'),
    },
  ];

  return (
    <div className="space-y-6 animate-panel-enter">
      {/* Header + Filters Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Municipal Grievance Intelligence</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live SQLite grievance metrics, cross-department recurrence clusters, and drill-down prevention tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Range Filter */}
          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#0F192D] p-1">
            {DATE_RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setDaysFilter(r.key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  daysFilter === r.key ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Department Filter */}
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter dashboard by department"
            className="rounded-lg border border-slate-800 bg-[#0F192D] px-3 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="All">All Departments</option>
            {departmentsList.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={loadSummary}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F192D] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <DatasetBanner dataset={data.dataset} totalComplaints={data.total_complaints} onDataUpdated={loadSummary} />

      {/* 8 Interactive Drill-Down KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="text-left rounded-xl border border-slate-800/90 bg-[#0F192D] p-4 flex flex-col justify-between hover:border-blue-500/40 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-xs font-medium text-slate-400 group-hover:text-slate-300">{kpi.label}</span>
                <Icon className={`h-4 w-4 shrink-0 ${kpi.accent}`} />
              </div>
              <div className="mt-3 text-2xl font-bold text-white font-mono-num">{kpi.value}</div>
              <div className="mt-1.5 text-xs text-slate-400 truncate w-full">{kpi.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Prevention Impact Summary Strip */}
      {data.prevention_impact && (
        <section className="rounded-xl border border-blue-500/25 bg-[#0F192D] p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-white">Prevention Impact Summary</h2>
                <span className="text-[11px] font-mono-num text-amber-300 border border-amber-500/30 bg-amber-950/30 px-2 py-0.5 rounded">
                  SIMULATED ESTIMATE INCLUDED
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">{data.prevention_impact.methodology_note}</p>
            </div>
            <Link
              to="/preventive-actions"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
            >
              Action Center <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-[#08101E]/85 p-3.5">
              <div className="text-xs text-slate-400">Recurring Hotspots</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-amber-300">
                {data.prevention_impact.recurring_hotspots.toLocaleString()}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Clusters with 3+ linked tickets</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#08101E]/85 p-3.5">
              <div className="text-xs text-slate-400">Active Work Orders</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-blue-300">
                {data.prevention_impact.active_work_orders.toLocaleString()}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.prevention_impact.completed_work_orders} verified closures
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3.5">
              <div className="flex items-center justify-between gap-1 text-xs text-emerald-200">
                <span>Est. Avoided (Sim)</span>
                <span className="font-mono-num text-[10px] text-amber-300">SIMULATED</span>
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-emerald-300">
                ~{data.prevention_impact.estimated_complaints_avoided.toLocaleString()}
              </div>
              <div className="mt-0.5 text-[11px] text-emerald-200/75">Modeled repeat avoidance</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#08101E]/85 p-3.5 flex flex-col justify-between">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Avoidance Share</span>
                <span className="font-mono-num text-emerald-300">
                  {data.prevention_impact.estimated_repeat_reduction_pct}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden my-2">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, data.prevention_impact.estimated_repeat_reduction_pct)}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-500">Based on cluster coverage</div>
            </div>
          </div>
        </section>
      )}

      {/* Charts Row 1: Department-Wise (Clickable Drill-Down) & Resolution + Recurrence Trends */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Department-Wise Complaints</h2>
              <p className="text-xs text-slate-400 mt-0.5">Click any bar to drill down into complaints</p>
            </div>
            <Link
              to="/reports"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
            >
              Full breakdown <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.department_wise.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No department statistics match the active filter.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={data.department_wise.slice(0, 8)}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" horizontal={false} />
                  <XAxis type="number" stroke="#64748B" fontSize={11} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="department"
                    stroke="#94A3B8"
                    fontSize={11}
                    width={175}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1526',
                      borderColor: '#1E293B',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="count"
                    name="Complaints"
                    fill="#3B82F6"
                    radius={[0, 4, 4, 0]}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const dept = (entry as unknown as { department?: string })?.department;
                      if (dept) navigate(`/complaints?department=${encodeURIComponent(dept)}`);
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Resolution &amp; Recurrence Trends</h2>
              <p className="text-xs text-slate-400 mt-0.5">Daily intake, resolved closures, and recurring filings</p>
            </div>
            <Link
              to="/ai-analysis"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
            >
              Inspect clusters <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.complaint_trends.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No trend data matches the active filter.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={data.complaint_trends} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="totalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="resGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="recGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#F43F5E" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="date" stroke="#64748B" fontSize={11} tickLine={false} minTickGap={24} />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1526',
                      borderColor: '#1E293B',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Total Intake"
                    stroke="#3B82F6"
                    strokeWidth={2}
                    fill="url(#totalGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="resolved"
                    name="Resolved"
                    stroke="#10B981"
                    strokeWidth={1.8}
                    fill="url(#resGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="recurring"
                    name="Recurring"
                    stroke="#F43F5E"
                    strokeWidth={2}
                    fill="url(#recGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Charts & High-Risk Row 2: Ward Distribution & High-Risk Areas (with Ward Drill-Down) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Ward-Wise Complaint Distribution</h2>
              <p className="text-xs text-slate-400 mt-0.5">Click any ward bar to drill into local complaints</p>
            </div>
            <Link
              to="/hotspot-map"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
            >
              Hotspot map <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {wardDist.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No ward distribution data matches the active filter.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={wardDist.slice(0, 8)} margin={{ top: 8, right: 12, left: 0, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis
                    dataKey="ward"
                    stroke="#94A3B8"
                    fontSize={10}
                    tickLine={false}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                    height={55}
                    tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 16)}…` : v)}
                  />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1526',
                      borderColor: '#1E293B',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="total"
                    name="Total"
                    fill="#3B82F6"
                    radius={[4, 4, 0, 0]}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const ward = (entry as unknown as { ward?: string })?.ward;
                      if (ward) navigate(`/complaints?ward=${encodeURIComponent(ward)}`);
                    }}
                  />
                  <Bar
                    dataKey="recurring"
                    name="Recurring"
                    fill="#F43F5E"
                    radius={[4, 4, 0, 0]}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const ward = (entry as unknown as { ward?: string })?.ward;
                      if (ward) navigate(`/complaints?ward=${encodeURIComponent(ward)}&recurring=true`);
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">High-Risk Areas</h2>
              <p className="text-xs text-slate-400 mt-0.5">Select any ward to inspect its grievance queue</p>
            </div>
            <Link
              to="/ai-analysis"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
            >
              Risk predictions <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {highRiskAreas.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
              No ward risk metrics computed yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {highRiskAreas.map((area) => (
                <button
                  key={area.ward}
                  type="button"
                  onClick={() => navigate(`/complaints?ward=${encodeURIComponent(area.ward)}`)}
                  className="w-full text-left py-3 px-2 -mx-2 rounded-lg hover:bg-slate-800/40 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100 truncate">{area.ward}</div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {area.primary_department} ·{' '}
                      <span className="font-mono-num">
                        {area.recurring}/{area.total} recurring
                      </span>
                      {area.escalated > 0 && (
                        <>
                          {' · '}
                          <span className="font-mono-num text-rose-300">{area.escalated} escalated</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono-num text-xs text-slate-300">
                      {Math.round(area.risk_score * 100)}%
                    </span>
                    <StatusTag value={area.risk_level} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Priority Alerts, Latest AI Insights, Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Priority Alerts */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400" />
              <h2 className="text-base font-semibold text-white">Priority Alerts</h2>
            </div>
            <Link to="/complaints" className="text-xs font-medium text-blue-400 hover:text-blue-300">
              View queue
            </Link>
          </div>
          {priorityAlerts.length === 0 ? (
            <p className="text-sm text-slate-400 py-6">No active critical or escalated alerts.</p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {priorityAlerts.slice(0, 5).map((alert) => (
                <div key={alert.id} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate">
                      <span className="font-mono-num text-slate-400 mr-1.5">
                        {alert.external_id || `#${alert.id}`}
                      </span>
                      {alert.title}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {alert.department_name} · {alert.ward || 'Area unlisted'}
                    </div>
                  </div>
                  <StatusTag value={alert.priority} />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Latest AI Insights */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <h2 className="text-base font-semibold text-white">Latest AI Insights</h2>
            </div>
            <Link to="/root-causes" className="text-xs font-medium text-blue-400 hover:text-blue-300">
              Root Cause Center
            </Link>
          </div>
          {latestInsights.length === 0 ? (
            <p className="text-sm text-slate-400 py-6">
              Run &ldquo;Analyze Complaints&rdquo; to generate root-cause hypotheses.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {latestInsights.map((ins) => (
                <div key={ins.id} className="py-2.5 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-slate-100 leading-snug">{ins.hypothesis_title}</div>
                    <span className="font-mono-num text-xs font-semibold text-blue-300 shrink-0">
                      {Math.round(ins.confidence_score * 100)}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {ins.departments_involved.join(' · ')} · {ins.related_count} linked tickets
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Activity */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-white">Recent Activity</h2>
            <Link to="/preventive-actions" className="text-xs font-medium text-blue-400 hover:text-blue-300">
              Action center
            </Link>
          </div>
          {recentActivity.length === 0 ? (
            <p className="text-sm text-slate-400 py-6">No recent database activity recorded.</p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {recentActivity.slice(0, 5).map((ev, idx) => (
                <div key={`${ev.type}-${idx}`} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate">{ev.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">{ev.detail}</div>
                  </div>
                  <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                    {ev.timestamp ? ev.timestamp.slice(0, 10) : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Complaints Table */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-semibold text-white">Recent Complaints</h2>
            <p className="text-xs text-slate-400 mt-0.5">Latest citizen grievances logged in SQLite</p>
          </div>
          <div className="flex items-center gap-4">
            <Link
              to="/preventive-actions"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
            >
              <Wrench className="h-3.5 w-3.5 text-blue-400" />
              Work Orders ({data.open_work_orders})
            </Link>
            <Link
              to="/complaints"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              View all complaints <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                <th className="py-3 px-5">ID</th>
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Ward / Area</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Reported</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {data.recent_complaints.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-400">
                    No complaints recorded for the active filter.
                  </td>
                </tr>
              ) : (
                data.recent_complaints.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-5 font-mono-num text-xs text-slate-300 whitespace-nowrap">
                      {c.external_id || `#${c.id}`}
                    </td>
                    <td className="py-3 px-4 text-slate-100 font-medium max-w-xs truncate">
                      {c.title}
                      {c.is_recurring && (
                        <span className="ml-2 text-[11px] font-normal text-rose-400">· Recurring</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{c.department_name}</td>
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap">{c.ward || c.location_text || '—'}</td>
                    <td className="py-3 px-4">
                      <StatusTag value={c.status} />
                    </td>
                    <td className="py-3 px-5 text-right font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {c.reported_at.slice(0, 10)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
