import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronDown, ChevronUp, ClipboardPlus, GitBranch, ShieldAlert, X } from 'lucide-react';
import { api } from '../services/api';
import type { RootCauseItem } from '../types';
import { StatusTag } from '../components/StatusTag';

interface RootCauseExplorerPageProps {
  refreshSignal: number;
  onMutated: () => void;
}

export function RootCauseExplorerPage({ refreshSignal, onMutated }: RootCauseExplorerPageProps) {
  const [rootCauses, setRootCauses] = useState<RootCauseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [draftTarget, setDraftTarget] = useState<RootCauseItem | null>(null);
  const [recForm, setRecForm] = useState({
    title: '',
    action_plan: '',
    target_department: '',
    priority: 'High',
    estimated_impact: '',
  });
  const [savingRec, setSavingRec] = useState(false);
  const [recNotice, setRecNotice] = useState<string | null>(null);
  const navigate = useNavigate();

  const loadRootCauses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getRootCauses();
      setRootCauses(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load root-cause hypotheses.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRootCauses();
  }, [loadRootCauses, refreshSignal]);

  function openDraftModal(rc: RootCauseItem) {
    setDraftTarget(rc);
    setRecForm({
      title: `Preventive Intervention: ${rc.hypothesis_title.slice(0, 80)}`,
      action_plan: rc.recommended_investigation,
      target_department: rc.departments_involved[0] || 'Municipal Operations',
      priority: rc.confidence_score >= 0.8 ? 'Critical' : 'High',
      estimated_impact: `Addresses ${rc.related_complaint_ids.length} linked recurring complaints`,
    });
  }

  async function handleSaveRecommendation(e: React.FormEvent) {
    e.preventDefault();
    if (!draftTarget) return;
    setSavingRec(true);
    setError(null);
    try {
      await api.createRecommendation({
        root_cause_id: draftTarget.id,
        cluster_id: draftTarget.cluster_id,
        title: recForm.title,
        action_plan: recForm.action_plan,
        target_department: recForm.target_department,
        priority: recForm.priority,
        estimated_impact: recForm.estimated_impact,
      });
      setDraftTarget(null);
      setRecNotice('Preventive recommendation saved and queued for approval.');
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save recommendation.');
    } finally {
      setSavingRec(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Root Cause Explorer</h1>
          <p className="mt-1 text-sm text-slate-400">
            Cross-department causal hypotheses derived from clustered grievances, spatial overlap, and shared timelines.
          </p>
        </div>
      </div>

      {/* Mandatory Human Verification Notice */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 flex items-start gap-3">
        <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-sm text-slate-200">
          <span className="font-semibold text-amber-200">Human Verification Required: </span>
          All root causes below are AI-generated hypotheses based on grievance correlation and require field engineering
          verification before structural excavation or budget allocation.
        </div>
      </div>

      {recNotice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 flex items-center justify-between text-sm text-emerald-300">
          <span>{recNotice}</span>
          <button
            type="button"
            onClick={() => navigate('/preventive-actions')}
            className="text-xs font-semibold text-emerald-200 underline hover:text-white"
          >
            Go to Preventive Actions
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-52 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          ))}
        </div>
      ) : rootCauses.length === 0 ? (
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center">
          <GitBranch className="mx-auto h-10 w-10 text-slate-500" />
          <h2 className="mt-3 text-base font-semibold text-white">No root-cause hypotheses available</h2>
          <p className="mt-1 text-sm text-slate-400 max-w-md mx-auto">
            Run &ldquo;Analyze Complaints&rdquo; from the top bar or AI Analysis page to detect cross-department root
            causes.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {rootCauses.map((rc) => {
            const confPct = Math.round(rc.confidence_score * 100);
            const isExpanded = expandedId === rc.id;

            return (
              <article
                key={rc.id}
                className="rounded-xl border border-slate-800/90 bg-[#0F192D] overflow-hidden"
              >
                <div className="p-5 space-y-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-1.5 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300 font-medium">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>{rc.verification_status}</span>
                        <span aria-hidden="true" className="text-slate-500">
                          ·
                        </span>
                        <span className="text-slate-400 font-mono-num">
                          {rc.related_complaint_ids.length} related complaints
                        </span>
                      </div>
                      <h2 className="text-lg font-semibold text-white">{rc.hypothesis_title}</h2>
                      <p className="text-sm text-slate-300 leading-relaxed">{rc.hypothesis_description}</p>
                    </div>

                    {/* Confidence Score Box */}
                    <div className="shrink-0 rounded-lg border border-slate-800 bg-[#08101E] px-4 py-3 min-w-[180px]">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>Confidence Score</span>
                        <span className="font-mono-num font-semibold text-blue-300">{confPct}%</span>
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            confPct >= 80 ? 'bg-blue-500' : confPct >= 65 ? 'bg-sky-500' : 'bg-amber-500'
                          }`}
                          style={{ width: `${confPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Departments & Investigation */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 pt-2">
                    <div className="rounded-lg border border-slate-800/80 bg-[#08101E]/70 p-4">
                      <h3 className="text-xs font-semibold text-slate-400 mb-2">Supporting Evidence</h3>
                      <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                        {rc.supporting_evidence.map((ev, idx) => (
                          <li key={idx} className="leading-relaxed">
                            {ev}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-lg border border-slate-800/80 bg-[#08101E]/70 p-4 flex flex-col justify-between gap-3">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-400 mb-1.5">Departments Involved</h3>
                        <p className="text-sm text-slate-100 font-medium">
                          {rc.departments_involved.join(' · ')}
                        </p>
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-slate-400 mb-1.5">Recommended Field Investigation</h3>
                        <p className="text-xs text-slate-300 leading-relaxed">{rc.recommended_investigation}</p>
                      </div>
                    </div>
                  </div>

                  {/* Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : rc.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
                    >
                      {isExpanded ? (
                        <>
                          Hide Related Complaints <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          View Related Complaints ({rc.related_complaints.length}) <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => openDraftModal(rc)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/15 px-3.5 py-2 text-xs font-medium text-blue-300 hover:bg-blue-600/25 transition-colors"
                    >
                      <ClipboardPlus className="h-3.5 w-3.5" />
                      Generate Preventive Recommendation
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-800 bg-[#08101E]/80 px-5 py-4 divide-y divide-slate-800/70">
                    {rc.related_complaints.map((c) => (
                      <div key={c.id} className="py-2.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-100 truncate">
                            <span className="font-mono-num text-xs text-slate-400 mr-2">
                              {c.external_id || `#${c.id}`}
                            </span>
                            {c.title}
                          </div>
                          <div className="text-xs text-slate-400">
                            {c.department_name} · {c.ward || c.location_text || 'Location unavailable'} ·{' '}
                            {c.reported_at.slice(0, 10)}
                          </div>
                        </div>
                        <StatusTag value={c.status} />
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Generate Recommendation Modal */}
      {draftTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#0F192D] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h2 className="text-base font-semibold text-white">Generate Preventive Recommendation</h2>
              <button
                type="button"
                onClick={() => setDraftTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRecommendation} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Recommendation Title</label>
                <input
                  type="text"
                  required
                  value={recForm.title}
                  onChange={(e) => setRecForm({ ...recForm, title: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Preventive Action Plan</label>
                <textarea
                  required
                  rows={4}
                  value={recForm.action_plan}
                  onChange={(e) => setRecForm({ ...recForm, action_plan: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Target Department</label>
                  <input
                    type="text"
                    required
                    value={recForm.target_department}
                    onChange={(e) => setRecForm({ ...recForm, target_department: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Priority</label>
                  <select
                    value={recForm.priority}
                    onChange={(e) => setRecForm({ ...recForm, priority: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Estimated Impact</label>
                <input
                  type="text"
                  value={recForm.estimated_impact}
                  onChange={(e) => setRecForm({ ...recForm, estimated_impact: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setDraftTarget(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRec}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {savingRec ? 'Saving...' : 'Save Recommendation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
