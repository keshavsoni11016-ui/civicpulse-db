import React, { useCallback, useEffect, useState } from 'react';
import { BrainCircuit, ChevronDown, ChevronUp, GitMerge, Play, Sparkles } from 'lucide-react';
import { api } from '../services/api';
import type { AnalysisRunResult, ClusterItem } from '../types';
import { StatusTag } from '../components/StatusTag';

interface AiAnalysisPageProps {
  refreshSignal: number;
  onAnalysisComplete: () => void;
}

export function AiAnalysisPage({ refreshSignal, onAnalysisComplete }: AiAnalysisPageProps) {
  const [clusters, setClusters] = useState<ClusterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<AnalysisRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const loadClusters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getClusters();
      setClusters(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load clusters.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClusters();
  }, [loadClusters, refreshSignal]);

  async function handleRunAnalysis() {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runAnalysis();
      setLastRun(res);
      await loadClusters();
      onAnalysisComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Execute Bar */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AI Grievance Clustering & Pattern Engine</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Runs Python TF-IDF vectorization, cosine text similarity, spatial-temporal proximity fusion, and DBSCAN
            clustering on live SQLite complaints to surface hidden cross-department patterns.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunAnalysis}
          disabled={running}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          <Play className="h-4 w-4" />
          {running ? 'Analyzing Complaints...' : 'Analyze Complaints'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Last Execution Result */}
      {lastRun && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-950/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-blue-200">
              <Sparkles className="h-4 w-4 text-blue-400" />
              Analysis Completed ({lastRun.engine})
            </div>
            {lastRun.analyzed_at && (
              <span className="font-mono-num text-xs text-slate-400">{lastRun.analyzed_at}</span>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-5 text-sm">
            <div>
              <div className="text-xs text-slate-400">Complaints Analyzed</div>
              <div className="font-mono-num text-lg font-bold text-white">{lastRun.complaints_analyzed}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Recurring Flagged</div>
              <div className="font-mono-num text-lg font-bold text-rose-300">{lastRun.recurring_flagged ?? 0}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Clusters Detected</div>
              <div className="font-mono-num text-lg font-bold text-blue-300">{lastRun.clusters_detected}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Root-Cause Hypotheses</div>
              <div className="font-mono-num text-lg font-bold text-amber-300">{lastRun.root_causes_generated}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">New Recommendations</div>
              <div className="font-mono-num text-lg font-bold text-emerald-300">
                {lastRun.recommendations_generated}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Clusters List */}
      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          ))}
        </div>
      ) : clusters.length === 0 ? (
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center">
          <BrainCircuit className="mx-auto h-10 w-10 text-slate-500" />
          <h2 className="mt-3 text-base font-semibold text-white">No AI clusters computed yet</h2>
          <p className="mt-1 text-sm text-slate-400 max-w-md mx-auto">
            Click &ldquo;Analyze Complaints&rdquo; above to run TF-IDF + cosine similarity + DBSCAN clustering on the
            complaints stored in SQLite.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {clusters.map((cl) => {
            const isExpanded = expandedId === cl.id;
            const isCrossDept = cl.related_departments.length > 1;
            return (
              <div
                key={cl.id}
                className="rounded-xl border border-slate-800/90 bg-[#0F192D] overflow-hidden"
              >
                <div className="p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono-num text-blue-400 font-medium">
                          {cl.complaint_count} complaints
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{Math.round(cl.avg_similarity * 100)}% avg similarity</span>
                        <span aria-hidden="true">·</span>
                        <span>{cl.ward_focus || 'Multi-ward'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{cl.time_span_days} day window</span>
                      </div>
                      <h2 className="text-lg font-semibold text-white">{cl.cluster_label}</h2>
                      <p className="text-sm text-slate-300">{cl.summary}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : cl.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#08101E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/40 whitespace-nowrap shrink-0 self-start"
                    >
                      {isExpanded ? (
                        <>
                          Hide Complaints <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Inspect Sample ({cl.sample_complaints.length}) <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-slate-300">
                      <GitMerge className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                      <span className="text-slate-400">
                        {isCrossDept ? 'Cross-department linkage:' : 'Department:'}
                      </span>
                      <span>{cl.related_departments.join(' · ')}</span>
                    </div>
                    <div className="text-slate-400 truncate">
                      Keywords: <span className="text-slate-300">{cl.keywords.slice(0, 5).join(', ')}</span>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-800 bg-[#08101E]/70 px-5 py-4">
                    <div className="text-xs font-medium text-slate-400 mb-3">
                      Sample Grievances in {cl.cluster_label}
                    </div>
                    <div className="divide-y divide-slate-800/70">
                      {cl.sample_complaints.map((sc) => (
                        <div key={sc.id} className="py-2.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-100 truncate">
                              <span className="font-mono-num text-xs text-slate-400 mr-2">
                                {sc.external_id || `#${sc.id}`}
                              </span>
                              {sc.title}
                            </div>
                            <div className="text-xs text-slate-400">
                              {sc.department_name} · {sc.ward || sc.location_text || 'Location unavailable'} ·{' '}
                              {sc.reported_at.slice(0, 10)}
                            </div>
                          </div>
                          <div className="shrink-0">
                            <StatusTag value={sc.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
