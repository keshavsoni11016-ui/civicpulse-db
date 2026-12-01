import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import {
  ArrowDown,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardPlus,
  Clock,
  FileSearch,
  Flag,
  GitBranch,
  Layers,
  MapPin,
  MapPinOff,
  Network,
  Repeat,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { CausalGraph, CausalGraphEdge, CausalGraphNode, RootCauseItem } from '../types';
import { StatusTag } from '../components/StatusTag';

interface RootCauseExplorerPageProps {
  refreshSignal: number;
  onMutated: () => void;
}

const DEPT_COLORS: Record<string, string> = {
  'Roads & Bridges': '#F59E0B',
  'Water Supply': '#38BDF8',
  'Stormwater Drainage': '#3B82F6',
  'Street Lighting': '#FACC15',
  'Electrical Maintenance': '#A855F7',
  'Solid Waste Management': '#10B981',
  'Public Health & Sanitation': '#F43F5E',
};

export function RootCauseExplorerPage({ refreshSignal, onMutated }: RootCauseExplorerPageProps) {
  const [rootCauses, setRootCauses] = useState<RootCauseItem[]>([]);
  const [causalGraphs, setCausalGraphs] = useState<CausalGraph[]>([]);
  const [selectedGraphId, setSelectedGraphId] = useState<number | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Verification & approval workflow state
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [approvingRecId, setApprovingRecId] = useState<number | null>(null);

  // Recommendation modal state
  const [draftTarget, setDraftTarget] = useState<RootCauseItem | null>(null);
  const [recForm, setRecForm] = useState({
    title: '',
    action_plan: '',
    target_department: '',
    priority: 'High',
    estimated_impact: '',
  });
  const [savingRec, setSavingRec] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const navigate = useNavigate();

  const loadRootCauses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rcs, intel] = await Promise.all([api.getRootCauses(), api.getAiIntelligence()]);
      setRootCauses(rcs);
      const graphs = intel.causal_graphs || [];
      setCausalGraphs(graphs);
      if (graphs.length > 0) {
        setSelectedGraphId((prev) => {
          const valid = prev !== null && graphs.some((g) => g.root_cause_id === prev);
          const nextId = valid ? prev : graphs[0].root_cause_id;
          const targetGraph = graphs.find((g) => g.root_cause_id === nextId) || graphs[0];
          setSelectedNodeId((prevNode) =>
            prevNode && targetGraph.nodes.some((n) => n.id === prevNode)
              ? prevNode
              : targetGraph.nodes[3]?.id || targetGraph.nodes[0]?.id || null
          );
          return nextId;
        });
      } else {
        setSelectedGraphId(null);
        setSelectedNodeId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load root-cause hypotheses.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRootCauses();
  }, [loadRootCauses, refreshSignal]);

  const activeGraph = useMemo(
    () => causalGraphs.find((g) => g.root_cause_id === selectedGraphId) || causalGraphs[0] || null,
    [causalGraphs, selectedGraphId]
  );

  const activeRootCause = useMemo(
    () => (activeGraph ? rootCauses.find((r) => r.id === activeGraph.root_cause_id) || null : null),
    [activeGraph, rootCauses]
  );

  const activeNode: CausalGraphNode | null =
    selectedEdgeIdx === null
      ? activeGraph?.nodes.find((n) => n.id === selectedNodeId) || activeGraph?.nodes[0] || null
      : null;

  const activeEdge: CausalGraphEdge | null =
    selectedEdgeIdx !== null && activeGraph ? activeGraph.edges[selectedEdgeIdx] || null : null;

  // Embedded Leaflet hotspot map setup
  const hasActiveGraph = !loading && activeGraph !== null;
  useEffect(() => {
    if (!hasActiveGraph || !mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [12.9716, 77.5946],
      zoom: 13,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, [hasActiveGraph]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = layerGroupRef.current;
    if (!map || !layer || !activeGraph) return;

    map.invalidateSize();
    layer.clearLayers();
    const pts = (activeGraph.hotspot_points || []).filter(
      (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
    );
    if (pts.length === 0) return;

    const esc = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const bounds: L.LatLngExpression[] = [];
    for (const p of pts) {
      bounds.push([p.latitude, p.longitude]);
      const color = DEPT_COLORS[p.department_name] || '#3B82F6';
      const marker = L.circleMarker([p.latitude, p.longitude], {
        radius: 7,
        color,
        fillColor: color,
        fillOpacity: 0.78,
        weight: 1.5,
      });
      marker.bindPopup(
        `<div style="min-width:190px;line-height:1.4;">
          <div style="font-size:11px;color:#93C5FD;font-weight:600;">${esc(p.external_id || `#${p.id}`)} · ${esc(
          p.department_name
        )}</div>
          <div style="font-size:12px;font-weight:600;margin:3px 0;color:#F8FAFC;">${esc(p.title)}</div>
          <div style="font-size:11px;color:#94A3B8;">Status: ${esc(p.status)} · Priority: ${esc(p.priority)}</div>
        </div>`
      );
      marker.addTo(layer);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 15 });
    }
  }, [activeGraph]);

  function handleSelectGraph(rcId: number) {
    setSelectedGraphId(rcId);
    setSelectedEdgeIdx(null);
    setVerifyNote('');
    const g = causalGraphs.find((item) => item.root_cause_id === rcId);
    if (g) {
      setSelectedNodeId(g.nodes[3]?.id || g.nodes[0]?.id || null);
    }
  }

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
      setNotice('Preventive recommendation saved and queued for approval.');
      await loadRootCauses();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save recommendation.');
    } finally {
      setSavingRec(false);
    }
  }

  async function handleVerifyHypothesis(rcId: number, decision: 'verify' | 'dispute' | 'reset') {
    setVerifyingId(rcId);
    setError(null);
    try {
      const updated = await api.verifyRootCause(rcId, decision, verifyNote.trim() || undefined);
      setNotice(
        decision === 'verify'
          ? `Hypothesis #${rcId} marked Verified by Engineer.`
          : decision === 'dispute'
          ? `Hypothesis #${rcId} flagged for field re-evaluation.`
          : `Hypothesis #${rcId} reset to unverified AI Hypothesis status.`
      );
      setVerifyNote('');
      setRootCauses((prev) => prev.map((r) => (r.id === rcId ? { ...r, ...updated } : r)));
      await loadRootCauses();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update hypothesis verification status.');
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleApproveLinkedRecommendation(recId: number) {
    setApprovingRecId(recId);
    setError(null);
    try {
      await api.decideRecommendation(recId, 'approve');
      setNotice('Linked preventive recommendation approved. Dispatch a work order from Preventive Actions.');
      await loadRootCauses();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve linked recommendation.');
    } finally {
      setApprovingRecId(null);
    }
  }

  function getNodeIcon(kind: string) {
    if (kind === 'complaint') return Layers;
    if (kind === 'similarity') return Repeat;
    if (kind === 'departments' || kind === 'infrastructure') return Network;
    if (kind === 'hypothesis') return ShieldAlert;
    if (kind === 'evidence') return FileSearch;
    return ClipboardCheck;
  }

  const verifiedCount = rootCauses.filter((r) => r.verification_status.toLowerCase().includes('verified')).length;
  const hypothesisCount = rootCauses.filter((r) => r.verification_status.toLowerCase().includes('hypothesis')).length;

  return (
    <div className="space-y-6 animate-panel-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Root Cause Intelligence Center</h1>
          <p className="mt-1 text-sm text-slate-400">
            6-stage explainable causal investigation linking citizen complaints, semantic similarity, cross-department
            correlations, hypotheses, evidence, and preventive actions.
          </p>
        </div>
        {rootCauses.length > 0 && (
          <div className="flex items-center gap-3 text-xs text-slate-400 font-mono-num whitespace-nowrap">
            <span>{rootCauses.length} hypotheses</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-300">{verifiedCount} verified</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-300">{hypothesisCount} pending review</span>
          </div>
        )}
      </div>

      {/* Mandatory Human Verification Notice */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 flex items-start gap-3">
        <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-sm text-slate-200">
          <span className="font-semibold text-amber-200">AI Hypothesis vs. Verified Fact: </span>
          Unverified root causes are AI-inferred hypotheses generated from text cohesion, GPS proximity, temporal
          windows, and utility coupling. Field engineers must verify or flag findings before structural excavation.
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-emerald-300">
          <span>{notice}</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/preventive-actions')}
              className="text-xs font-semibold text-emerald-200 underline hover:text-white whitespace-nowrap"
            >
              Open Preventive Actions
            </button>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="text-emerald-300/80 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-80 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
          <div className="h-60 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
        </div>
      ) : rootCauses.length === 0 ? (
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-10 text-center">
          <GitBranch className="mx-auto h-10 w-10 text-slate-500" />
          <h2 className="mt-3 text-base font-semibold text-white">No root-cause hypotheses available</h2>
          <p className="mt-1 text-sm text-slate-400 max-w-md mx-auto">
            Run &ldquo;Analyze Complaints&rdquo; from the top bar or click &ldquo;Start AI Investigation&rdquo; to
            explore the 6-stage causal relationship graph.
          </p>
        </div>
      ) : (
        <>
          {/* Interactive 6-Stage Relationship Graph */}
          {activeGraph && (
            <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 space-y-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-white">6-Stage Causal Investigation Graph</h2>
                    <StatusTag value={activeGraph.verification_status} />
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {activeGraph.ward_focus ? `${activeGraph.ward_focus} · ` : ''}
                    Click any stage or connection edge below to inspect supporting signals, complaints, and evidence.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="graph-select" className="text-xs text-slate-400 whitespace-nowrap">
                    Investigation Chain:
                  </label>
                  <select
                    id="graph-select"
                    value={activeGraph.root_cause_id}
                    onChange={(e) => handleSelectGraph(Number(e.target.value))}
                    className="rounded-lg border border-slate-700 bg-[#08101E] px-3 py-1.5 text-xs text-slate-100 max-w-sm focus:border-blue-500 focus:outline-none"
                  >
                    {causalGraphs.map((g) => (
                      <option key={g.root_cause_id} value={g.root_cause_id}>
                        {g.hypothesis_title.slice(0, 68)} ({Math.round(g.confidence_score * 100)}%)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 6-Stage Nodes & 5 Interactive Connection Edges */}
              <div className="overflow-x-auto pb-2">
                <div className="flex flex-col xl:flex-row xl:items-stretch gap-1.5 min-w-0 xl:min-w-[1100px]">
                  {activeGraph.nodes.map((node, idx) => {
                    const Icon = getNodeIcon(node.kind);
                    const isSelected = selectedEdgeIdx === null && activeNode?.id === node.id;
                    const edge = activeGraph.edges[idx];
                    const isEdgeSelected = selectedEdgeIdx === idx;
                    const edgeStrength = edge?.strength_score ? Math.round(edge.strength_score * 100) : null;
                    return (
                      <React.Fragment key={node.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEdgeIdx(null);
                            setSelectedNodeId(node.id);
                          }}
                          className={`flex-1 min-w-[155px] text-left rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${
                            isSelected
                              ? 'border-blue-500 bg-blue-600/15 ring-1 ring-blue-500/40'
                              : node.kind === 'hypothesis'
                              ? 'border-amber-500/35 bg-amber-950/15 hover:border-amber-400/60'
                              : node.kind === 'solution'
                              ? 'border-emerald-500/30 bg-emerald-950/15 hover:border-emerald-400/50'
                              : 'border-slate-800 bg-[#08101E] hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-mono-num text-[11px] text-blue-300 font-medium truncate">
                              {node.step}. {node.stage_label || `Stage ${node.step}`}
                            </span>
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isSelected
                                  ? 'text-blue-400'
                                  : node.kind === 'hypothesis'
                                  ? 'text-amber-400'
                                  : node.kind === 'solution'
                                  ? 'text-emerald-400'
                                  : 'text-slate-400'
                              }`}
                            />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-white leading-snug line-clamp-2">
                              {node.title}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-400 line-clamp-2">{node.subtitle}</div>
                          </div>
                          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1.5 text-[11px]">
                            <span className="font-mono-num text-blue-300 font-medium truncate">
                              {node.metric_label}
                            </span>
                            <span className="text-slate-400 truncate max-w-[78px]">{node.departments[0]}</span>
                          </div>
                        </button>

                        {idx < activeGraph.nodes.length - 1 && edge && (
                          <button
                            type="button"
                            onClick={() => setSelectedEdgeIdx(idx)}
                            title={`Inspect connection: ${edge.label}`}
                            className={`flex xl:flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[10px] transition-colors shrink-0 xl:w-[68px] ${
                              isEdgeSelected
                                ? 'border-blue-500 bg-blue-600/20 text-blue-200 ring-1 ring-blue-500/40'
                                : 'border-slate-800/80 bg-[#08101E]/80 text-slate-400 hover:border-blue-500/40 hover:text-blue-300'
                            }`}
                          >
                            <ArrowRight className="hidden xl:block h-3.5 w-3.5 text-blue-400" />
                            <ArrowDown className="xl:hidden h-3.5 w-3.5 text-blue-400" />
                            <span className="font-medium leading-tight text-center line-clamp-2">
                              {edge.signal_type || edge.label}
                            </span>
                            {edgeStrength !== null && (
                              <span className="font-mono-num text-[10px] text-blue-300">{edgeStrength}%</span>
                            )}
                          </button>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {/* Selected Connection Edge Inspector */}
              {activeEdge && selectedEdgeIdx !== null && (
                <div className="rounded-xl border border-blue-500/35 bg-[#08101E] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-blue-300">
                        Selected Connection Link · {activeEdge.signal_type || activeEdge.label}
                      </div>
                      <h3 className="mt-0.5 text-base font-semibold text-white">
                        {activeGraph.nodes[selectedEdgeIdx]?.stage_label} →{' '}
                        {activeGraph.nodes[selectedEdgeIdx + 1]?.stage_label}
                      </h3>
                    </div>
                    {activeEdge.strength_score !== undefined && (
                      <div className="rounded-lg border border-slate-800 bg-[#0F192D] px-3 py-1.5 font-mono-num text-xs text-blue-300">
                        Link Strength: {Math.round(activeEdge.strength_score * 100)}%
                      </div>
                    )}
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {activeEdge.evidence_detail || activeEdge.label}
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-slate-800/80 text-xs">
                    <div className="rounded-lg border border-slate-800 bg-[#0F192D] p-3">
                      <div className="text-slate-400 mb-1">Source Stage</div>
                      <div className="font-semibold text-white">{activeGraph.nodes[selectedEdgeIdx]?.title}</div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-[#0F192D] p-3">
                      <div className="text-slate-400 mb-1">Target Stage</div>
                      <div className="font-semibold text-white">{activeGraph.nodes[selectedEdgeIdx + 1]?.title}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Selected Node Evidence & Complaint Inspector */}
              {activeNode && (
                <div className="rounded-xl border border-slate-800 bg-[#08101E] p-4 sm:p-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-blue-300">
                      <span>Selected Stage · {activeNode.stage_label || `Stage ${activeNode.step}`}</span>
                      <span className="font-mono-num">{activeNode.metric_label}</span>
                    </div>
                    <h3 className="text-base font-semibold text-white">{activeNode.title}</h3>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{activeNode.description}</p>

                    {activeNode.why_generated && (
                      <div className="rounded-lg border border-blue-500/25 bg-blue-950/20 p-3 text-xs text-blue-200 leading-relaxed">
                        <span className="font-semibold">Evidence Rationale: </span>
                        {activeNode.why_generated}
                      </div>
                    )}

                    <div className="flex items-center gap-2 text-xs text-slate-300 pt-1">
                      <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span className="text-slate-400">Departments:</span>
                      <span className="font-medium">{activeNode.departments.join(' · ')}</span>
                    </div>

                    {activeNode.evidence.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/80">
                        <div className="text-xs font-semibold text-slate-400 mb-1.5">Stage Evidence</div>
                        <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                          {activeNode.evidence.map((ev, i) => (
                            <li key={i}>{ev}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-7 border-t lg:border-t-0 lg:border-l border-slate-800 pt-4 lg:pt-0 lg:pl-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-2.5">
                        <span className="text-xs font-semibold text-slate-300">
                          Linked Complaints ({activeNode.complaints.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              activeGraph.ward_focus
                                ? `/complaints?ward=${encodeURIComponent(activeGraph.ward_focus)}`
                                : '/complaints'
                            )
                          }
                          className="text-xs text-blue-400 hover:text-blue-300"
                        >
                          Open Filtered Registry
                        </button>
                      </div>
                      {activeNode.complaints.length === 0 ? (
                        <p className="text-xs text-slate-400">No individual complaints attached to this stage.</p>
                      ) : (
                        <div className="divide-y divide-slate-800/70 max-h-56 overflow-y-auto">
                          {activeNode.complaints.map((c) => (
                            <div key={c.id} className="py-2 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-100 truncate">
                                  <span className="font-mono-num text-blue-400 mr-1.5">
                                    {c.external_id || `#${c.id}`}
                                  </span>
                                  {c.title}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {c.department_name} · {c.ward || c.location_text || 'Area unlisted'} ·{' '}
                                  {c.reported_at.slice(0, 10)}
                                </div>
                              </div>
                              <StatusTag value={c.status} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
                      {activeGraph.recommendation_id && activeGraph.recommendation_status === 'Proposed' && (
                        <button
                          type="button"
                          disabled={approvingRecId === activeGraph.recommendation_id}
                          onClick={() => handleApproveLinkedRecommendation(activeGraph.recommendation_id!)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-600/20 px-3.5 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-50 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {approvingRecId === activeGraph.recommendation_id
                            ? 'Approving...'
                            : 'Approve Linked Recommendation'}
                        </button>
                      )}
                      {activeRootCause && (
                        <button
                          type="button"
                          onClick={() => openDraftModal(activeRootCause)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
                        >
                          <ClipboardPlus className="h-3.5 w-3.5" />
                          Create Joint Preventive Recommendation
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Confidence Breakdown + Human Verification & Approval Workflow */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 pt-1">
                {/* Confidence Score Breakdown */}
                <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#08101E] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-200">Confidence Score Breakdown</h3>
                    <span className="font-mono-num text-sm font-bold text-blue-300">
                      {Math.round(activeGraph.confidence_score * 100)}% overall
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Computed from multi-signal feature weights rather than a black-box guess. Requires engineer sign-off
                    to convert into a verified operational finding.
                  </p>
                  {activeGraph.confidence_breakdown ? (
                    <div className="space-y-2.5 pt-1">
                      {[
                        {
                          label: 'Text & Concept Cohesion',
                          val: activeGraph.confidence_breakdown.text_cohesion,
                          bar: 'bg-blue-500',
                        },
                        {
                          label: 'Spatial Proximity (GPS)',
                          val: activeGraph.confidence_breakdown.spatial_proximity,
                          bar: 'bg-sky-400',
                        },
                        {
                          label: 'Temporal Density',
                          val: activeGraph.confidence_breakdown.temporal_density,
                          bar: 'bg-indigo-400',
                        },
                        {
                          label: 'Cross-Department Signal',
                          val: activeGraph.confidence_breakdown.cross_dept_signal,
                          bar: 'bg-amber-400',
                        },
                      ].map((row) => {
                        const pct = Math.round(row.val * 100);
                        return (
                          <div key={row.label} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-300">{row.label}</span>
                              <span className="font-mono-num text-slate-200">{pct}%</span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                              <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">Run AI analysis to compute feature breakdown.</p>
                  )}
                </div>

                {/* Human Verification & Approval Workflow */}
                <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#08101E] p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-200">
                        Human Verification &amp; Approval Workflow
                      </h3>
                      <StatusTag value={activeGraph.verification_status} />
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span>
                        Recommendation:{' '}
                        <span className="text-slate-200 font-medium">
                          {activeGraph.recommendation_status || 'None drafted'}
                        </span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Work Order:{' '}
                        <span className="font-mono-num text-slate-200 font-medium">
                          {activeGraph.work_order_code
                            ? `${activeGraph.work_order_code} (${activeGraph.work_order_status})`
                            : 'Not dispatched'}
                        </span>
                      </span>
                    </div>

                    <div>
                      <label htmlFor="verify-note-input" className="block text-[11px] font-medium text-slate-400 mb-1">
                        Field Engineer Verification Note (optional)
                      </label>
                      <input
                        id="verify-note-input"
                        type="text"
                        value={verifyNote}
                        onChange={(e) => setVerifyNote(e.target.value)}
                        placeholder="e.g., Acoustic sounding confirmed distribution joint leak below asphalt..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0F192D] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingId === activeGraph.root_cause_id}
                        onClick={() => handleVerifyHypothesis(activeGraph.root_cause_id, 'verify')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/35 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verify Hypothesis
                      </button>
                      <button
                        type="button"
                        disabled={verifyingId === activeGraph.root_cause_id}
                        onClick={() => handleVerifyHypothesis(activeGraph.root_cause_id, 'dispute')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/15 border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-600/25 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Flag className="h-3.5 w-3.5" />
                        Flag for Re-Evaluation
                      </button>
                      {!activeGraph.verification_status.toLowerCase().includes('hypothesis') && (
                        <button
                          type="button"
                          disabled={verifyingId === activeGraph.root_cause_id}
                          onClick={() => handleVerifyHypothesis(activeGraph.root_cause_id, 'reset')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F192D] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50 whitespace-nowrap"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reset
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate('/preventive-actions')}
                      className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
                    >
                      Manage Work Orders →
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Complaint Timeline & Embedded Geographic Hotspot Map */}
          {activeGraph && (
            <section className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
              {/* Complaint Timeline */}
              <div className="lg:col-span-6 rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-blue-400" />
                    <h2 className="text-base font-semibold text-white">Complaint Sequence Timeline</h2>
                  </div>
                  <span className="font-mono-num text-xs text-slate-400">
                    {(activeGraph.timeline || []).length} events
                  </span>
                </div>
                <p className="text-xs text-slate-400 mb-3">
                  Chronological sequence showing how initial complaints preceded downstream secondary failures.
                </p>

                {!activeGraph.timeline || activeGraph.timeline.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center rounded-lg border border-slate-800 bg-[#08101E] p-6 text-xs text-slate-400">
                    No timestamped events attached to this hypothesis.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/70 max-h-80 overflow-y-auto pr-1">
                    {activeGraph.timeline.map((item, idx) => (
                      <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="font-mono-num text-blue-300 font-semibold">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            <span className="font-mono-num">{item.reported_at.slice(0, 10)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-slate-300">{item.external_id || `#${item.id}`}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.department_name}</span>
                            {item.is_recurring && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-rose-300 font-medium">Recurring</span>
                              </>
                            )}
                          </div>
                          <div className="text-xs font-medium text-slate-100 mt-0.5 truncate">{item.title}</div>
                        </div>
                        <StatusTag value={item.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Embedded Geographic Hotspot Map */}
              <div className="lg:col-span-6 rounded-xl border border-slate-800/90 bg-[#0F192D] p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-blue-400" />
                    <h2 className="text-base font-semibold text-white">Geographic Hotspot Cluster</h2>
                  </div>
                  <span className="font-mono-num text-xs text-slate-400">
                    {(activeGraph.hotspot_points || []).length} mapped pins
                  </span>
                </div>
                <p className="text-xs text-slate-400 mb-3">
                  Spatial co-location of complaints contributing to this hypothesis ({activeGraph.ward_focus || 'Ward cluster'}).
                </p>

                <div className="relative flex-1 min-h-[290px] rounded-xl border border-slate-800 overflow-hidden bg-[#08101E]">
                  <div ref={mapContainerRef} className="h-full min-h-[290px] w-full z-0" />
                  {(!activeGraph.hotspot_points || activeGraph.hotspot_points.length === 0) && (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#08101E]/95 p-6 text-center">
                      <MapPinOff className="h-8 w-8 text-amber-400" />
                      <div className="mt-2 text-xs font-semibold text-white">GPS Coordinates Unavailable</div>
                      <p className="mt-1 text-xs text-slate-400 max-w-xs">
                        Linked complaints lack valid latitude/longitude coordinates. CivicPulse AI does not fabricate
                        map locations.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Hypothesis Cards List */}
          <div className="space-y-5">
            {rootCauses.map((rc) => {
              const confPct = Math.round(rc.confidence_score * 100);
              const isExpanded = expandedId === rc.id;
              const matchingGraph = causalGraphs.find((g) => g.root_cause_id === rc.id);

              return (
                <article
                  key={rc.id}
                  className="rounded-xl border border-slate-800/90 bg-[#0F192D] overflow-hidden"
                >
                  <div className="p-5 space-y-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="space-y-1.5 max-w-3xl">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <StatusTag value={rc.verification_status} />
                          <span aria-hidden="true" className="text-slate-500">
                            ·
                          </span>
                          <span className="text-slate-400 font-mono-num">
                            {rc.related_complaint_ids.length} related complaints
                          </span>
                          {matchingGraph?.ward_focus && (
                            <>
                              <span aria-hidden="true" className="text-slate-500">
                                ·
                              </span>
                              <span className="text-slate-300">{matchingGraph.ward_focus}</span>
                            </>
                          )}
                        </div>
                        <h2 className="text-lg font-semibold text-white">{rc.hypothesis_title}</h2>
                        <p className="text-sm text-slate-300 leading-relaxed">{rc.hypothesis_description}</p>
                        {matchingGraph?.why_generated && (
                          <p className="text-xs text-blue-300/90 pt-1">
                            <span className="font-semibold">Why Generated: </span>
                            {matchingGraph.why_generated}
                          </p>
                        )}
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
                          <h3 className="text-xs font-semibold text-slate-400 mb-1.5">
                            Recommended Field Investigation
                          </h3>
                          <p className="text-xs text-slate-300 leading-relaxed">{rc.recommended_investigation}</p>
                        </div>
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                      <div className="flex flex-wrap items-center gap-4">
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
                              View Related Complaints ({rc.related_complaints.length}){' '}
                              <ChevronDown className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectGraph(rc.id);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="text-xs font-medium text-blue-400 hover:text-blue-300"
                        >
                          Inspect in 6-Stage Graph
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!rc.verification_status.toLowerCase().includes('verified') && (
                          <button
                            type="button"
                            disabled={verifyingId === rc.id}
                            onClick={() => handleVerifyHypothesis(rc.id, 'verify')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-600/15 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-600/25 disabled:opacity-50 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verify
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openDraftModal(rc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/15 px-3.5 py-2 text-xs font-medium text-blue-300 hover:bg-blue-600/25 transition-colors whitespace-nowrap"
                        >
                          <ClipboardPlus className="h-3.5 w-3.5" />
                          Generate Preventive Recommendation
                        </button>
                      </div>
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
        </>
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
