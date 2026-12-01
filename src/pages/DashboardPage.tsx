import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Layers,
  RefreshCw,
  Repeat,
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

export function DashboardPage({ refreshSignal }: DashboardPageProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboardSummary();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary, refreshSignal]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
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

  const kpis = [
    {
      label: 'Total Complaints',
      value: data.total_complaints,
      icon: Layers,
      accent: 'text-blue-400',
      sub: `${data.open_work_orders} active work orders`,
    },
    {
      label: 'Pending Complaints',
      value: data.pending_complaints,
      icon: Clock,
      accent: 'text-amber-400',
      sub: 'Open, in progress, or escalated',
    },
    {
      label: 'Resolved Complaints',
      value: data.resolved_complaints,
      icon: CheckCircle2,
      accent: 'text-emerald-400',
      sub:
        data.total_complaints > 0
          ? `${Math.round((data.resolved_complaints / data.total_complaints) * 100)}% resolution rate`
          : 'No records yet',
    },
    {
      label: 'Recurring Complaints',
      value: data.recurring_complaints,
      icon: Repeat,
      accent: 'text-rose-400',
      sub: 'Clustered repeat grievances',
    },
    {
      label: 'AI-Detected Clusters',
      value: data.ai_clusters,
      icon: BrainCircuit,
      accent: 'text-sky-400',
      sub: 'TF-IDF + DBSCAN groups',
    },
    {
      label: 'Root-Cause Alerts',
      value: data.root_cause_alerts,
      icon: AlertCircle,
      accent: 'text-amber-300',
      sub: 'Hypotheses awaiting review',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Municipal Grievance Intelligence</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live overview of citizen complaints, repeat patterns, AI clusters, and preventive interventions.
          </p>
        </div>
        <button
          type="button"
          onClick={loadSummary}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0F192D] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Data
        </button>
      </div>

      <DatasetBanner dataset={data.dataset} totalComplaints={data.total_complaints} onDataUpdated={loadSummary} />

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400">{kpi.label}</span>
                <Icon className={`h-4 w-4 shrink-0 ${kpi.accent}`} />
              </div>
              <div className="mt-3 text-2xl font-bold text-white font-mono-num">
                {kpi.value.toLocaleString()}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400 truncate">{kpi.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Department-wise Chart */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Department-Wise Complaints</h2>
              <p className="text-xs text-slate-400 mt-0.5">Distribution across municipal departments</p>
            </div>
            <Link
              to="/reports"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              Full breakdown <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.department_wise.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No department statistics available yet.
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
                    width={145}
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
                  <Bar dataKey="count" name="Complaints" fill="#3B82F6" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Complaint Trends Chart */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Complaint Reporting Trends</h2>
              <p className="text-xs text-slate-400 mt-0.5">Daily intake volume vs. recurring complaints</p>
            </div>
            <Link
              to="/ai-analysis"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              Inspect clusters <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.complaint_trends.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No trend data available yet.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={data.complaint_trends} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="totalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.0} />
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
                    name="Total Complaints"
                    stroke="#3B82F6"
                    strokeWidth={2}
                    fill="url(#totalGrad)"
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
                    No complaints recorded yet.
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
