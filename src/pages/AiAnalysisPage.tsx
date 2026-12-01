import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  GitCompare,
  GitMerge,
  Play,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { api } from '../services/api';
import type { AiIntelligenceData, AnalysisRunResult, ClusterItem } from '../types';
import { StatusTag } from '../components/StatusTag';

interface AiAnalysisPageProps {
  refreshSignal: number;
  onAnalysisComplete: () => void;
}

type TabKey = 'clusters' | 'matches' | 'cross-dept' | 'risk';

export function AiAnalysisPage({ refreshSignal, onAnalysisComplete }: AiAnalysisPageProps) {
  const [clusters, setClusters] = useState<ClusterItem[]>([]);
  const [intel, setIntel] = useState<AiIntelligenceData | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('clusters');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<AnalysisRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clusterList, intelData] = await Promise.all([api.getClusters(), api.getAiIntelligence()]);
      setClusters(clusterList);
      setIntel(intelData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI intelligence.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  async function handleRunAnalysis() {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runAnalysis();
      setLastRun(res);
      await loadData();
      onAnalysisComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setRunning(false);
    }
  }

  const smartMatches = intel?.smart_matches || [];
  const crossDeptLinks = intel?.cross_department_links || [];
  const repeatPredictions = intel?.repeat_predictions || [];

  return (
    <div className="space-y-6 animate-panel-enter">
      {/* Header & Execute Bar */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            AI Intelligence, Clustering & Repeat Prediction
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Executes TF-IDF vectorization, cosine similarity, spatial-temporal fusion, and DBSCAN to detect duplicate
            grievances, cross-department links, and repeat-complaint risk areas.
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

      {/* Segmented Intelligence Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/90 bg-[#0F192D] p-1.5 w-fit max-w-full overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('clusters')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'clusters' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800/60'
          }`}
        >
          <BrainCircuit className="h-3.5 w-3.5" />
          Detected Clusters ({clusters.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('matches')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'matches' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800/60'
          }`}
        >
          <GitCompare className="h-3.5 w-3.5" />
          Smart Similarity Matches ({smartMatches.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cross-dept')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'cross-dept' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800/60'
          }`}
        >
          <GitMerge className="h-3.5 w-3.5" />
          Cross-Department Links ({crossDeptLinks.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('risk')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'risk' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800/60'
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5" />
          Repeat-Complaint Prediction ({repeatPredictions.length})
        </button>
      </div>

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* Tab 1: Clusters */}
          {activeTab === 'clusters' && (
            clusters.length === 0 ? (
              <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center">
                <BrainCircuit className="mx-auto h-10 w-10 text-slate-500" />
                <h2 className="mt-3 text-base font-semibold text-white">No AI clusters computed yet</h2>
                <p className="mt-1 text-sm text-slate-400 max-w-md mx-auto">
                  Click &ldquo;Analyze Complaints&rdquo; above to run TF-IDF + cosine similarity + DBSCAN clustering on
                  the complaints stored in SQLite.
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
            )
          )}

          {/* Tab 2: Smart Similarity Matches */}
          {activeTab === 'matches' && (
            <div className="space-y-4">
              {smartMatches.length === 0 ? (
                <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center text-sm text-slate-400">
                  No high-similarity pairs computed yet. Click &ldquo;Analyze Complaints&rdquo; first.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {smartMatches.map((pair, idx) => (
                    <div
                      key={`${pair.complaint_a.id}-${pair.complaint_b.id}-${idx}`}
                      className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 text-slate-400">
                          <span className="font-mono-num font-semibold text-emerald-300">
                            {Math.round(pair.similarity_score * 100)}% combined similarity
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{Math.round(pair.text_similarity * 100)}% text</span>
                          {pair.distance_km !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{pair.distance_km} km apart</span>
                            </>
                          )}
                        </div>
                        {pair.cross_department && (
                          <span className="text-xs font-medium text-blue-300">Cross-Department Match</span>
                        )}
                      </div>

                      <div className="space-y-2 border-t border-slate-800 pt-3">
                        <div className="text-xs">
                          <span className="font-mono-num text-blue-400 mr-2">
                            {pair.complaint_a.external_id || `#${pair.complaint_a.id}`}
                          </span>
                          <span className="font-medium text-white">{pair.complaint_a.title}</span>
                          <div className="text-slate-400 mt-0.5">
                            {pair.complaint_a.department_name} · {pair.complaint_a.ward || 'No ward'}
                          </div>
                        </div>
                        <div className="text-xs border-t border-slate-800/60 pt-2">
                          <span className="font-mono-num text-sky-400 mr-2">
                            {pair.complaint_b.external_id || `#${pair.complaint_b.id}`}
                          </span>
                          <span className="font-medium text-white">{pair.complaint_b.title}</span>
                          <div className="text-slate-400 mt-0.5">
                            {pair.complaint_b.department_name} · {pair.complaint_b.ward || 'No ward'}
                          </div>
                        </div>
                      </div>

                      {pair.shared_keywords.length > 0 && (
                        <div className="text-[11px] text-slate-400 pt-1">
                          Shared terms:{' '}
                          <span className="text-slate-200">{pair.shared_keywords.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Cross-Department Intelligence */}
          {activeTab === 'cross-dept' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 flex items-start gap-3">
                <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-xs sm:text-sm text-slate-200">
                  Cross-department links identify spatial and temporal overlaps between municipal divisions (e.g., Roads
                  &amp; Water, Drainage &amp; Solid Waste). Field verification is required before dispatching joint crews.
                </p>
              </div>
              {crossDeptLinks.length === 0 ? (
                <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center text-sm text-slate-400">
                  No multi-department clusters found yet. Run AI Analysis or Launch AI Demo to inspect cross-department
                  relationships.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {crossDeptLinks.map((link) => (
                    <div
                      key={`${link.dept_a}-${link.dept_b}`}
                      className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-base font-semibold text-white">
                          {link.dept_a} <span className="text-blue-400 mx-1">↔</span> {link.dept_b}
                        </div>
                        <span className="font-mono-num text-xs text-blue-300">
                          {Math.round(link.avg_similarity * 100)}% avg similarity
                        </span>
                      </div>
                      <p className="text-sm text-slate-300 leading-relaxed">{link.insight}</p>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 pt-2 border-t border-slate-800">
                        <span className="font-mono-num text-slate-200">{link.shared_complaints} linked complaints</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{link.cluster_count} cluster(s)</span>
                        {link.wards.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">Wards: {link.wards.slice(0, 3).join(', ')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Repeat-Complaint Risk Prediction */}
          {activeTab === 'risk' && (
            <div className="space-y-4">
              {repeatPredictions.length === 0 ? (
                <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center text-sm text-slate-400">
                  No area risk predictions available yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {repeatPredictions.map((pred) => {
                    const pct = Math.round(pred.risk_score * 100);
                    return (
                      <div
                        key={pred.area}
                        className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs text-slate-400">{pred.primary_department}</div>
                            <h3 className="text-base font-semibold text-white truncate">{pred.area}</h3>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-mono-num text-sm font-bold text-slate-200">{pct}%</span>
                            <StatusTag value={`${pred.risk_level} Risk`} />
                          </div>
                        </div>

                        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              pred.risk_level === 'High'
                                ? 'bg-rose-500'
                                : pred.risk_level === 'Medium'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <div className="space-y-1.5 pt-1">
                          <div className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                            Factors Behind Risk Tier
                          </div>
                          <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                            {pred.factors.map((f, i) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
