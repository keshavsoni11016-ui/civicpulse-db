import React, { useCallback, useEffect, useState } from 'react';
import { Check, ClipboardCheck, Plus, Wrench, X } from 'lucide-react';
import { api } from '../services/api';
import type { RecommendationItem, WorkOrderItem } from '../types';
import { StatusTag } from '../components/StatusTag';

interface PreventiveActionsPageProps {
  refreshSignal: number;
  onMutated: () => void;
}

const DEPARTMENTS = [
  'Roads & Bridges',
  'Water Supply',
  'Stormwater Drainage',
  'Street Lighting',
  'Electrical Maintenance',
  'Solid Waste Management',
  'Public Health & Sanitation',
  'Traffic Engineering',
  'Parks & Horticulture',
];

const WO_STATUSES = ['Open', 'Assigned', 'In Progress', 'Completed', 'Cancelled'];

export function PreventiveActionsPage({ refreshSignal, onMutated }: PreventiveActionsPageProps) {
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recFilter, setRecFilter] = useState<'All' | 'Proposed' | 'Approved' | 'Rejected'>('All');

  const [showWoModal, setShowWoModal] = useState(false);
  const [savingWo, setSavingWo] = useState(false);
  const [woForm, setWoForm] = useState({
    recommendation_id: null as number | null,
    root_cause_id: null as number | null,
    title: '',
    description: '',
    assigned_department: 'Roads & Bridges',
    priority: 'High',
    due_date: '',
    notes: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recs, wos] = await Promise.all([api.getRecommendations(), api.getWorkOrders()]);
      setRecommendations(recs);
      setWorkOrders(wos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load preventive actions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  async function handleDecide(id: number, action: 'approve' | 'reject') {
    setError(null);
    try {
      await api.decideRecommendation(id, action);
      await loadData();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update recommendation.');
    }
  }

  function openWoFromRecommendation(rec: RecommendationItem) {
    setWoForm({
      recommendation_id: rec.id,
      root_cause_id: rec.root_cause_id,
      title: rec.title,
      description: rec.action_plan,
      assigned_department: rec.target_department || 'Roads & Bridges',
      priority: rec.priority || 'High',
      due_date: '',
      notes: rec.estimated_impact || '',
    });
    setShowWoModal(true);
  }

  function openBlankWoModal() {
    setWoForm({
      recommendation_id: null,
      root_cause_id: null,
      title: '',
      description: '',
      assigned_department: 'Roads & Bridges',
      priority: 'High',
      due_date: '',
      notes: '',
    });
    setShowWoModal(true);
  }

  async function handleCreateWorkOrder(e: React.FormEvent) {
    e.preventDefault();
    setSavingWo(true);
    setError(null);
    try {
      await api.createWorkOrder({
        recommendation_id: woForm.recommendation_id,
        root_cause_id: woForm.root_cause_id,
        title: woForm.title,
        description: woForm.description,
        assigned_department: woForm.assigned_department,
        priority: woForm.priority,
        due_date: woForm.due_date || undefined,
        notes: woForm.notes || undefined,
      });
      setShowWoModal(false);
      await loadData();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create work order.');
    } finally {
      setSavingWo(false);
    }
  }

  async function handleUpdateWoStatus(id: number, status: string) {
    setError(null);
    try {
      await api.updateWorkOrder(id, { status });
      await loadData();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update work order status.');
    }
  }

  async function handleUpdateWoDept(id: number, assigned_department: string) {
    setError(null);
    try {
      await api.updateWorkOrder(id, { assigned_department });
      await loadData();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reassign department.');
    }
  }

  const filteredRecs = recommendations.filter((r) => recFilter === 'All' || r.status === recFilter);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Preventive Actions & Work Orders</h1>
          <p className="mt-1 text-sm text-slate-400">
            Review AI-generated preventive recommendations, approve interventions, and dispatch trackable work orders.
          </p>
        </div>
        <button
          type="button"
          onClick={openBlankWoModal}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Create Work Order
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Recommendations Section */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-blue-400" />
            <h2 className="text-lg font-semibold text-white">Preventive Recommendations</h2>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0F192D] p-1">
            {(['All', 'Proposed', 'Approved', 'Rejected'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRecFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  recFilter === tab ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-48 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
            <div className="h-48 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          </div>
        ) : filteredRecs.length === 0 ? (
          <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-8 text-center text-sm text-slate-400">
            No {recFilter === 'All' ? '' : recFilter.toLowerCase()} recommendations found. Run AI Analysis or draft one
            from the Root Cause Explorer.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredRecs.map((rec) => (
              <div
                key={rec.id}
                className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-400">
                      {rec.target_department} · {rec.priority} Priority
                    </span>
                    <StatusTag value={rec.status} />
                  </div>
                  <h3 className="text-base font-semibold text-white">{rec.title}</h3>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 leading-relaxed bg-[#08101E] rounded-lg border border-slate-800/80 p-3">
                    {rec.action_plan}
                  </pre>
                  {rec.estimated_impact && (
                    <div className="text-xs text-blue-300">Expected Impact: {rec.estimated_impact}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
                  <div className="flex items-center gap-2">
                    {rec.status !== 'Approved' && (
                      <button
                        type="button"
                        onClick={() => handleDecide(rec.id, 'approve')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/35 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30 transition-colors"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </button>
                    )}
                    {rec.status !== 'Rejected' && (
                      <button
                        type="button"
                        onClick={() => handleDecide(rec.id, 'reject')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/15 border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-600/25 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openWoFromRecommendation(rec)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/15 px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-600/25 transition-colors"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Create Work Order
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Work Orders Table */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-blue-400" />
            <h2 className="text-base font-semibold text-white">Active Work Orders ({workOrders.length})</h2>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Code</th>
                <th className="py-3 px-4">Work Order</th>
                <th className="py-3 px-4">Assigned Department</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {workOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-400">
                    No work orders created yet. Approve a recommendation or click &ldquo;Create Work Order&rdquo;.
                  </td>
                </tr>
              ) : (
                workOrders.map((wo) => (
                  <tr key={wo.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-5 font-mono-num text-xs text-blue-300 whitespace-nowrap">
                      {wo.work_order_code}
                    </td>
                    <td className="py-3 px-4 max-w-sm">
                      <div className="font-medium text-slate-100 truncate">{wo.title}</div>
                      <div className="text-xs text-slate-400 truncate">{wo.description}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={wo.assigned_department}
                        onChange={(e) => handleUpdateWoDept(wo.id, e.target.value)}
                        aria-label={`Department for ${wo.work_order_code}`}
                        className="rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                      >
                        {Array.from(new Set([...DEPARTMENTS, wo.assigned_department])).map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <StatusTag value={wo.priority} />
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={wo.status}
                        onChange={(e) => handleUpdateWoStatus(wo.id, e.target.value)}
                        aria-label={`Status for ${wo.work_order_code}`}
                        className="rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                      >
                        {WO_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-5 text-right font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {wo.created_at.slice(0, 10)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create Work Order Modal */}
      {showWoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#0F192D] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h2 className="text-base font-semibold text-white">Create Preventive Work Order</h2>
              <button
                type="button"
                onClick={() => setShowWoModal(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateWorkOrder} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Work Order Title *</label>
                <input
                  type="text"
                  required
                  value={woForm.title}
                  onChange={(e) => setWoForm({ ...woForm, title: e.target.value })}
                  placeholder="e.g., Acoustic leak survey & sub-base repair at 12th Main"
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Scope & Instructions *</label>
                <textarea
                  required
                  rows={3}
                  value={woForm.description}
                  onChange={(e) => setWoForm({ ...woForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Assigned Department *</label>
                  <select
                    value={woForm.assigned_department}
                    onChange={(e) => setWoForm({ ...woForm, assigned_department: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    {Array.from(new Set([...DEPARTMENTS, woForm.assigned_department])).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Priority</label>
                  <select
                    value={woForm.priority}
                    onChange={(e) => setWoForm({ ...woForm, priority: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Target Due Date</label>
                  <input
                    type="date"
                    value={woForm.due_date}
                    onChange={(e) => setWoForm({ ...woForm, due_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Notes</label>
                  <input
                    type="text"
                    value={woForm.notes}
                    onChange={(e) => setWoForm({ ...woForm, notes: e.target.value })}
                    placeholder="Optional field notes"
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowWoModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingWo}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {savingWo ? 'Creating...' : 'Dispatch Work Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
