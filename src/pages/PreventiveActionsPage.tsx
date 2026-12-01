import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Check, CheckCircle2, ClipboardCheck, Edit3, Plus, Wrench, X } from 'lucide-react';
import { api } from '../services/api';
import type { RecommendationItem, RepeatPrediction, WorkOrderItem } from '../types';
import { StatusTag } from '../components/StatusTag';

interface PreventiveActionsPageProps {
  refreshSignal: number;
  onMutated: () => void;
}

const DEPARTMENTS = [
  'Water Supply & Roads & Bridges',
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
const PROGRESS_STAGES = ['Open', 'Assigned', 'In Progress', 'Completed'];
const WO_FILTER_TABS = ['All', 'Open', 'Assigned', 'In Progress', 'Completed'] as const;

function deriveRiskTier(priority: string, confidenceScore?: number | null): string {
  const conf = confidenceScore ?? 0;
  if (priority === 'Critical' || conf >= 0.85) return 'Critical Risk';
  if (priority === 'High' || conf >= 0.7) return 'Elevated Risk';
  return 'Moderate Risk';
}

export function PreventiveActionsPage({ refreshSignal, onMutated }: PreventiveActionsPageProps) {
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderItem[]>([]);
  const [repeatPredictions, setRepeatPredictions] = useState<RepeatPrediction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recFilter, setRecFilter] = useState<'All' | 'Proposed' | 'Approved' | 'Rejected'>('All');
  const [woFilter, setWoFilter] = useState<(typeof WO_FILTER_TABS)[number]>('All');

  const navigate = useNavigate();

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

  // Edit / Verify Completion Work Order modal
  const [editingWo, setEditingWo] = useState<WorkOrderItem | null>(null);
  const [verifyMode, setVerifyMode] = useState(false);
  const [editWoNotes, setEditWoNotes] = useState('');
  const [editWoStatus, setEditWoStatus] = useState('Open');
  const [editWoDept, setEditWoDept] = useState('');
  const [editWoDue, setEditWoDue] = useState('');
  const [savingWoEdit, setSavingWoEdit] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recs, wos, intel] = await Promise.all([
        api.getRecommendations(),
        api.getWorkOrders(),
        api.getAiIntelligence(),
      ]);
      setRecommendations(recs);
      setWorkOrders(wos);
      setRepeatPredictions(intel.repeat_predictions || []);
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
      setNotice(
        action === 'approve'
          ? 'Preventive recommendation approved for dispatch.'
          : 'Preventive recommendation marked rejected.'
      );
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

  function openWoFromHotspot(pred: RepeatPrediction) {
    setWoForm({
      recommendation_id: null,
      root_cause_id: null,
      title: `Preventive Audit & Dispatch: ${pred.area}`,
      description: `Targeted field inspection for ${pred.area} covering ${pred.recurring_complaints} recurring complaints across ${pred.departments.join(', ')}. Factors: ${pred.factors.slice(0, 2).join('; ')}`,
      assigned_department: pred.primary_department || 'Roads & Bridges',
      priority: pred.risk_level === 'High' ? 'Critical' : 'High',
      due_date: '',
      notes: `Live monitoring dispatch for ${pred.area} (Risk score ${pred.risk_score})`,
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

  function openEditWoModal(wo: WorkOrderItem, asVerification = false) {
    setEditingWo(wo);
    setVerifyMode(asVerification);
    setEditWoNotes(wo.notes || '');
    setEditWoStatus(asVerification ? 'Completed' : wo.status);
    setEditWoDept(wo.assigned_department);
    setEditWoDue(wo.due_date || '');
  }

  async function handleCreateWorkOrder(e: React.FormEvent) {
    e.preventDefault();
    setSavingWo(true);
    setError(null);
    try {
      const created = await api.createWorkOrder({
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
      setNotice(`Work order ${created.work_order_code} created and dispatched.`);
      await loadData();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create work order.');
    } finally {
      setSavingWo(false);
    }
  }

  async function handleSaveWoDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!editingWo) return;
    setSavingWoEdit(true);
    setError(null);
    try {
      const normalizedNotes =
        verifyMode && editWoStatus === 'Completed' && editWoNotes.trim() && !editWoNotes.includes('[Verified')
          ? `[Verified Complete] ${editWoNotes.trim()}`
          : editWoNotes;
      await api.updateWorkOrder(editingWo.id, {
        status: editWoStatus,
        assigned_department: editWoDept,
        notes: normalizedNotes,
        due_date: editWoDue || undefined,
      });
      setNotice(
        verifyMode && editWoStatus === 'Completed'
          ? `Work order ${editingWo.work_order_code} verified complete.`
          : `Work order ${editingWo.work_order_code} updated.`
      );
      setEditingWo(null);
      setVerifyMode(false);
      await loadData();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save work order updates.');
    } finally {
      setSavingWoEdit(false);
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
  const filteredWorkOrders = workOrders.filter((w) => woFilter === 'All' || w.status === woFilter);

  const proposedCount = recommendations.filter((r) => r.status === 'Proposed').length;
  const approvedCount = recommendations.filter((r) => r.status === 'Approved').length;
  const activeWoCount = workOrders.filter((w) => w.status !== 'Completed' && w.status !== 'Cancelled').length;
  const completedWoCount = workOrders.filter((w) => w.status === 'Completed').length;

  const woCountsByTab = useMemo(() => {
    const counts: Record<string, number> = { All: workOrders.length };
    for (const tab of WO_FILTER_TABS) {
      if (tab !== 'All') {
        counts[tab] = workOrders.filter((w) => w.status === tab).length;
      }
    }
    return counts;
  }, [workOrders]);

  const hotspotMonitoringRows = useMemo(() => {
    return repeatPredictions.map((pred) => {
      const areaLower = pred.area.toLowerCase();
      const matchedWo = workOrders.find(
        (w) =>
          w.title.toLowerCase().includes(areaLower) ||
          w.description.toLowerCase().includes(areaLower) ||
          (w.notes || '').toLowerCase().includes(areaLower) ||
          w.assigned_department === pred.primary_department
      );
      const matchedRec = recommendations.find(
        (r) =>
          r.title.toLowerCase().includes(areaLower) ||
          r.action_plan.toLowerCase().includes(areaLower) ||
          r.target_department === pred.primary_department
      );

      let coverage = 'Unassigned';
      if (matchedWo) {
        coverage =
          matchedWo.status === 'Completed'
            ? `Verified (${matchedWo.work_order_code})`
            : `${matchedWo.status} (${matchedWo.work_order_code})`;
      } else if (matchedRec) {
        coverage = matchedRec.status === 'Approved' ? 'Action Approved' : `Proposal ${matchedRec.status}`;
      }

      return { pred, matchedWo, matchedRec, coverage };
    });
  }, [repeatPredictions, workOrders, recommendations]);

  return (
    <div className="space-y-7 animate-panel-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Preventive Action Center</h1>
          <p className="mt-1 text-sm text-slate-400">
            Review AI preventive recommendations, dispatch joint work orders, verify field completion, and monitor live
            repeat-complaint areas.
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

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 flex items-center justify-between gap-3 text-sm text-emerald-300">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="text-emerald-300/80 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Intervention Progress Summary */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
          <div className="text-xs text-slate-400">Pending Review</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-blue-300">{proposedCount}</div>
          <div className="mt-1 text-xs text-slate-400">Proposed recommendations</div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
          <div className="text-xs text-slate-400">Approved Plans</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-emerald-300">{approvedCount}</div>
          <div className="mt-1 text-xs text-slate-400">Cleared for joint execution</div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
          <div className="text-xs text-slate-400">Active Work Orders</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-amber-300">{activeWoCount}</div>
          <div className="mt-1 text-xs text-slate-400">Open, assigned, or in progress</div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
          <div className="text-xs text-slate-400">Completed Interventions</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-white">{completedWoCount}</div>
          <div className="mt-1 text-xs text-slate-400">Verified field closures</div>
        </div>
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
            <h2 className="text-lg font-semibold text-white">AI Preventive Recommendations</h2>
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
            from the Root Cause Intelligence Center.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredRecs.map((rec) => {
              const riskTier = deriveRiskTier(rec.priority, rec.confidence_score);
              const linkedCount = rec.related_complaints?.length || 0;
              return (
                <div
                  key={rec.id}
                  className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-400">
                        {rec.target_department} · {rec.priority} Priority · {riskTier}
                        {rec.confidence_score ? ` · ${Math.round(rec.confidence_score * 100)}% conf.` : ''}
                      </span>
                      <StatusTag value={rec.status} />
                    </div>
                    <h3 className="text-base font-semibold text-white">{rec.title}</h3>
                    {rec.root_cause_title && (
                      <div className="text-xs text-amber-300/90">
                        Hypothesis Link: {rec.root_cause_title}
                        {linkedCount > 0 ? ` · ${linkedCount} linked complaints` : ''}
                      </div>
                    )}
                    <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 leading-relaxed bg-[#08101E] rounded-lg border border-slate-800/80 p-3">
                      {rec.action_plan}
                    </pre>

                    {rec.related_complaints && rec.related_complaints.length > 0 && (
                      <div className="text-xs text-slate-400 space-y-1">
                        <div className="font-medium text-slate-300">Connected Complaints:</div>
                        {rec.related_complaints.map((rc) => (
                          <div key={rc.id} className="truncate">
                            <span className="font-mono-num text-blue-400 mr-1.5">
                              {rc.external_id || `#${rc.id}`}
                            </span>
                            {rc.title} · {rc.department_name}
                          </div>
                        ))}
                      </div>
                    )}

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
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/35 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30 transition-colors whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      )}
                      {rec.status !== 'Rejected' && (
                        <button
                          type="button"
                          onClick={() => handleDecide(rec.id, 'reject')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/15 border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-600/25 transition-colors whitespace-nowrap"
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openWoFromRecommendation(rec)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/15 px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-600/25 transition-colors whitespace-nowrap"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      Create Work Order
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Work Orders Table with Status Filter Tabs, Progress Tracking & Verify Completion */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-blue-400" />
            <h2 className="text-base font-semibold text-white">
              Work Orders &amp; Intervention Progress ({filteredWorkOrders.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#08101E] p-1">
            {WO_FILTER_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setWoFilter(tab)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap font-mono-num ${
                  woFilter === tab ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab} ({woCountsByTab[tab] ?? 0})
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Code</th>
                <th className="py-3 px-4">Work Order &amp; Field Notes</th>
                <th className="py-3 px-4">Assigned Department</th>
                <th className="py-3 px-4">Progress</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Verification / Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredWorkOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-400">
                    {workOrders.length === 0
                      ? 'No work orders created yet. Approve a recommendation or click "Create Work Order".'
                      : `No work orders currently in "${woFilter}" status.`}
                  </td>
                </tr>
              ) : (
                filteredWorkOrders.map((wo) => {
                  const stageIdx = PROGRESS_STAGES.indexOf(wo.status);
                  const pct =
                    wo.status === 'Cancelled'
                      ? 0
                      : stageIdx >= 0
                      ? ((stageIdx + 1) / PROGRESS_STAGES.length) * 100
                      : 25;
                  const canVerify = wo.status !== 'Completed' && wo.status !== 'Cancelled';
                  return (
                    <tr key={wo.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-3 px-5 font-mono-num text-xs text-blue-300 whitespace-nowrap">
                        {wo.work_order_code}
                        <div className="mt-1">
                          <StatusTag value={wo.priority} />
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-sm">
                        <div className="font-medium text-slate-100 truncate">{wo.title}</div>
                        <div className="text-xs text-slate-400 truncate">{wo.description}</div>
                        {wo.notes && (
                          <div className="mt-1 text-xs text-sky-300/90 truncate">Note: {wo.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={wo.assigned_department}
                          onChange={(e) => handleUpdateWoDept(wo.id, e.target.value)}
                          aria-label={`Department for ${wo.work_order_code}`}
                          className="rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none max-w-[190px]"
                        >
                          {Array.from(new Set([...DEPARTMENTS, wo.assigned_department])).map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 min-w-[120px]">
                        <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-400 mb-1">
                          <span>{wo.status === 'Cancelled' ? 'Cancelled' : `${Math.round(pct)}%`}</span>
                          {wo.due_date && <span>Due {wo.due_date}</span>}
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              wo.status === 'Completed'
                                ? 'bg-emerald-500'
                                : wo.status === 'Cancelled'
                                ? 'bg-rose-500'
                                : 'bg-blue-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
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
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {canVerify && (
                            <button
                              type="button"
                              onClick={() => openEditWoModal(wo, true)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-600/15 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-600/25 whitespace-nowrap"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Verify Completion
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditWoModal(wo, false)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/50 hover:text-blue-300 whitespace-nowrap"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Notes
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Repeat-Complaint Monitoring */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-blue-400" />
            <h2 className="text-base font-semibold text-white">Live Repeat-Complaint Area Monitoring</h2>
          </div>
          <span className="text-xs text-slate-400">
            Live SQLite ward &amp; cluster recurrence cross-checked against active work orders
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                <th className="py-3 px-5">Area / Ward</th>
                <th className="py-3 px-4">Primary &amp; Linked Depts</th>
                <th className="py-3 px-4 text-right">Repeat / Total</th>
                <th className="py-3 px-4 text-right">Unresolved</th>
                <th className="py-3 px-4">Risk Signal</th>
                <th className="py-3 px-4">Mitigation Coverage</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-400">
                    Computing repeat-complaint risk signals...
                  </td>
                </tr>
              ) : hotspotMonitoringRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-400">
                    No recurring ward hotspots flagged yet. Run AI Analysis to evaluate spatial-temporal recurrence.
                  </td>
                </tr>
              ) : (
                hotspotMonitoringRows.map(({ pred, matchedWo, coverage }) => (
                  <tr key={pred.area} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-5 font-medium text-slate-100 whitespace-nowrap">{pred.area}</td>
                    <td className="py-3 px-4 text-xs text-slate-300 max-w-xs truncate">
                      {pred.departments.join(' · ')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-200 whitespace-nowrap">
                      <span className="text-rose-300 font-semibold">{pred.recurring_complaints}</span> /{' '}
                      {pred.total_complaints}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-amber-300 whitespace-nowrap">
                      {pred.unresolved_complaints}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <StatusTag value={pred.risk_level} />
                        <span className="font-mono-num text-xs text-slate-400">{pred.risk_score}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                      <span
                        className={
                          coverage.startsWith('Verified')
                            ? 'text-emerald-300 font-medium'
                            : coverage === 'Unassigned'
                            ? 'text-amber-300'
                            : 'text-sky-300'
                        }
                      >
                        {coverage}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/complaints?ward=${encodeURIComponent(pred.area)}`)}
                          className="rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1 text-xs text-slate-300 hover:border-blue-500/50 hover:text-white"
                        >
                          Complaints
                        </button>
                        {!matchedWo && (
                          <button
                            type="button"
                            onClick={() => openWoFromHotspot(pred)}
                            className="rounded-md border border-blue-500/35 bg-blue-600/15 px-2.5 py-1 text-xs font-medium text-blue-300 hover:bg-blue-600/25"
                          >
                            Dispatch Order
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit / Verify Completion Work Order Modal */}
      {editingWo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#0F192D] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <div>
                <div className="font-mono-num text-xs text-blue-400">
                  {editingWo.work_order_code}
                  {verifyMode ? ' · Field Completion Verification' : ''}
                </div>
                <h2 className="text-base font-semibold text-white">{editingWo.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingWo(null);
                  setVerifyMode(false);
                }}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveWoDetails} className="p-5 space-y-4">
              {verifyMode && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-200">
                  Confirm field inspection outcome and mark this work order Completed to track post-repair repeat
                  complaints in live monitoring.
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Status</label>
                  <select
                    value={editWoStatus}
                    onChange={(e) => setEditWoStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    {WO_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={editWoDue}
                    onChange={(e) => setEditWoDue(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Assigned Department</label>
                <select
                  value={editWoDept}
                  onChange={(e) => setEditWoDept(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                >
                  {Array.from(new Set([...DEPARTMENTS, editWoDept])).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {verifyMode ? 'Completion Verification Notes *' : 'Field Inspection Notes'}
                </label>
                <textarea
                  rows={4}
                  required={verifyMode}
                  value={editWoNotes}
                  onChange={(e) => setEditWoNotes(e.target.value)}
                  placeholder={
                    verifyMode
                      ? 'Document joint repair sign-off, pressure test pass, and sub-base restoration details...'
                      : 'Record joint inspection findings, pressure test readings, or repair progress...'
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setEditingWo(null);
                    setVerifyMode(false);
                  }}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingWoEdit}
                  className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${
                    verifyMode ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-blue-600 hover:bg-blue-500'
                  }`}
                >
                  {savingWoEdit
                    ? 'Saving...'
                    : verifyMode
                    ? 'Verify & Mark Completed'
                    : 'Save Notes & Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
                <label className="block text-xs font-medium text-slate-300 mb-1">Scope &amp; Instructions *</label>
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
