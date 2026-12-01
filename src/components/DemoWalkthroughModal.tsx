import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Droplets,
  GitBranch,
  Layers,
  MapPin,
  Presentation,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { Complaint, DashboardSummary, DemoScenarioResult, WorkOrderItem } from '../types';
import { StatusTag } from './StatusTag';

export type DemoModalTab = 'investigation' | 'walkthrough' | 'innovations' | 'comparison';

interface DemoWalkthroughModalProps {
  demoData: DemoScenarioResult;
  initialTab?: DemoModalTab;
  switchingScenario?: boolean;
  onSwitchScenario?: (scenario: 'road_water' | 'drain_waste') => void;
  onClose: () => void;
  onMutated: () => void;
  onCleared: () => void;
}

const PITCH_SCRIPT = [
  {
    window: '0:00 – 0:30',
    title: '1. The Civic Grievance Loop Problem',
    targetPath: '/',
    targetLabel: 'Open Impact Dashboard',
    talkingPoint:
      'Cities patch the same pothole repeatedly while an adjacent water main leak remains in a separate department queue. CivicPulse AI ingests 500 municipal grievances and quantifies repeat complaint % alongside simulated prevention impact.',
    highlight: 'Shows live SQLite metrics, date/department filters, and drill-down risk areas.',
  },
  {
    window: '0:30 – 1:00',
    title: '2. One-Click Live AI Investigation',
    targetPath: '/ai-analysis',
    targetLabel: 'Open AI Analysis',
    talkingPoint:
      'Using semantic concept fusion, TF-IDF cosine similarity, and Haversine spatial-temporal DBSCAN, CivicPulse flags repeated failures and connects co-located utility reports across separate department queues within ~100 meters.',
    highlight: 'Real Python TF-IDF + spatial-temporal clustering persisted in SQLite.',
  },
  {
    window: '1:00 – 1:30',
    title: '3. Root Cause Intelligence Center & Guardrails',
    targetPath: '/root-causes',
    targetLabel: 'Open Root Cause Center',
    talkingPoint:
      'Judges inspect the 6-stage graph (Complaints → Similarity → Cross-Dept Link → Hypothesis → Evidence → Preventive Action), confidence breakdown, timeline, and hotspot map. Engineers verify or dispute hypotheses before action.',
    highlight: 'Interactive nodes/edges, confidence breakdown, and human verification workflow.',
  },
  {
    window: '1:30 – 2:00',
    title: '4. Prevention Action Center & Closure Loop',
    targetPath: '/preventive-actions',
    targetLabel: 'Open Preventive Actions',
    talkingPoint:
      'Officers approve joint preventive recommendations, dispatch work orders across departments, verify completion in the field, and monitor whether repeat grievances drop in the targeted ward.',
    highlight: 'Live work-order lifecycle tracking and ward-level repeat monitoring.',
  },
];

const INNOVATION_PILLARS = [
  {
    badge: '01 · Semantic Hybrid Clustering',
    title: 'Concept-Augmented TF-IDF + Spatial-Temporal DBSCAN',
    detail:
      'Enriches grievance descriptions with municipal defect concepts (seepage, subsidence, drainage, electrical) and fuses cosine similarity with Haversine distance decay before clustering — catching repeat defects worded differently.',
  },
  {
    badge: '02 · Cross-Dept Synthesis',
    title: 'Multi-Department Infrastructure Signal Linking',
    detail:
      'Automatically links coupled infrastructure pairs (Roads & Water, Drainage & Solid Waste, Streetlight & Electrical) across departmental silos when tickets cluster in the same corridor.',
  },
  {
    badge: '03 · Explainable & Safe AI',
    title: '6-Stage Graph, Confidence Breakdown & Human Sign-Off',
    detail:
      'Exposes Text Cohesion, Spatial Proximity, Temporal Density, and Cross-Dept Signal scores alongside chronological timelines — always labeled as an unverified hypothesis until an engineer verifies it.',
  },
  {
    badge: '04 · Closed-Loop Prevention',
    title: 'Work Order Completion Verification & Repeat Monitoring',
    detail:
      'Converts hypotheses into trackable SQLite work orders with field completion verification, monitors repeat complaint pressure per linked ward, and validates clusters post-hoc against ground_truth.csv (0.994 ARI).',
  },
];

function SpatialMiniPlot({ complaints, primaryDept }: { complaints: Complaint[]; primaryDept: string }) {
  const geo = complaints.filter((c) => c.latitude !== null && c.longitude !== null);
  if (geo.length === 0) return null;

  const lats = geo.map((c) => c.latitude as number);
  const lngs = geo.map((c) => c.longitude as number);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = Math.max(0.0005, maxLat - minLat);
  const lngSpan = Math.max(0.0005, maxLng - minLng);

  return (
    <div className="rounded-xl border border-slate-800 bg-[#08101E] p-3.5 space-y-2">
      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span className="font-medium text-slate-200">Spatial Corridor Proximity (~100m Cluster Footprint)</span>
        <span className="font-mono-num">
          {minLat.toFixed(4)}°N, {minLng.toFixed(4)}°E
        </span>
      </div>
      <svg viewBox="0 0 360 120" className="w-full h-28 rounded-lg bg-[#0B1526] border border-slate-800/70">
        {/* Subtle grid */}
        <line x1="0" y1="60" x2="360" y2="60" stroke="#1E293B" strokeDasharray="3 3" />
        <line x1="180" y1="0" x2="180" y2="120" stroke="#1E293B" strokeDasharray="3 3" />
        <circle cx="180" cy="60" r="46" fill="#3B82F6" fillOpacity="0.06" stroke="#3B82F6" strokeOpacity="0.25" strokeDasharray="4 3" />
        {geo.map((c) => {
          const nx = 44 + (((c.longitude as number) - minLng) / lngSpan) * 272;
          const ny = 96 - (((c.latitude as number) - minLat) / latSpan) * 72;
          const isPrimary = c.department_name === primaryDept;
          return (
            <g key={c.id}>
              <circle
                cx={nx}
                cy={ny}
                r={6}
                fill={isPrimary ? '#F43F5E' : '#38BDF8'}
                fillOpacity={0.85}
                stroke="#08101E"
                strokeWidth={1.5}
              />
              <text x={nx + 9} y={ny + 3} fill="#CBD5E1" fontSize="9" fontFamily="monospace">
                {c.external_id}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500 inline-block" />
          {primaryDept}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-400 inline-block" />
          Co-located Utility Signal
        </span>
      </div>
    </div>
  );
}

export function DemoWalkthroughModal({
  demoData,
  initialTab = 'investigation',
  switchingScenario = false,
  onSwitchScenario,
  onClose,
  onMutated,
  onCleared,
}: DemoWalkthroughModalProps) {
  const isDrainScenario = demoData.scenario === 'drain_waste';
  const scenarioKey: 'road_water' | 'drain_waste' = isDrainScenario ? 'drain_waste' : 'road_water';

  const [activeTab, setActiveTab] = useState<DemoModalTab>(initialTab);
  const [step, setStep] = useState(1);
  const [recStatus, setRecStatus] = useState(demoData.recommendation.status);
  const [approving, setApproving] = useState(false);
  const [creatingWo, setCreatingWo] = useState(false);
  const [createdWo, setCreatedWo] = useState<WorkOrderItem | null>(null);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [woNotes, setWoNotes] = useState('');
  const [woDept, setWoDept] = useState(demoData.recommendation.target_department);
  const navigate = useNavigate();

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setStep(1);
    setRecStatus(demoData.recommendation.status);
    setCreatedWo(null);
    setError(null);
    setWoDept(demoData.recommendation.target_department);
    setWoNotes(
      demoData.scenario === 'drain_waste'
        ? 'Synthetic Demo: Relocate overflowing open bin and install inlet screens before hydro-jetting Market Junction culvert.'
        : 'Synthetic Demo: Coordinate acoustic leak scan at MG Road Metro Gate 2 prior to sub-base compaction.'
    );
  }, [demoData]);

  useEffect(() => {
    let active = true;
    api
      .getDashboardSummary()
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch(() => {
        // Non-blocking metrics enrichment inside presentation modal
      });
    return () => {
      active = false;
    };
  }, []);

  const primaryDeptName = isDrainScenario ? 'Drainage & Sewage' : 'Roads & Bridges';
  const secondaryDeptName = isDrainScenario ? 'Solid Waste Management' : 'Water Supply';
  const wardShort = isDrainScenario ? 'Ward 8 · Market Junction' : 'Ward 14 · MG Road Corridor';

  const primaryComplaints = demoData.complaints.filter((c) => c.department_name === primaryDeptName);
  const secondaryComplaints = demoData.complaints.filter((c) => c.department_name === secondaryDeptName);

  const STEPS = [
    { id: 1, label: 'Area Complaints' },
    { id: 2, label: isDrainScenario ? 'Repeat Flooding' : 'Repeat Potholes' },
    { id: 3, label: isDrainScenario ? 'Waste Dumping Link' : 'Water Leakage Link' },
    { id: 4, label: 'Root-Cause Hypothesis' },
    { id: 5, label: '6-Stage Graph & Evidence' },
    { id: 6, label: 'Joint Inspection' },
    { id: 7, label: 'Approve Action' },
    { id: 8, label: 'Dispatch Work Order' },
  ];

  async function handleApprove() {
    setApproving(true);
    setError(null);
    try {
      const res = await api.decideRecommendation(demoData.recommendation.id, 'approve');
      setRecStatus(res.status);
      onMutated();
      setStep(8);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve synthetic demo recommendation.');
    } finally {
      setApproving(false);
    }
  }

  async function handleCreateWorkOrder() {
    setCreatingWo(true);
    setError(null);
    try {
      const wo = await api.createWorkOrder({
        recommendation_id: demoData.recommendation.id,
        root_cause_id: demoData.root_cause.id,
        title: isDrainScenario
          ? '[SYNTHETIC DEMO] Inlet Trash Screens & Drain Desilting — Ward 8'
          : '[SYNTHETIC DEMO] Joint Leak Survey & Sub-Base Repair — MG Road Gate 2',
        description: demoData.recommendation.action_plan,
        assigned_department: woDept,
        priority: 'Critical',
        due_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        notes: woNotes,
      });
      setCreatedWo(wo);
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create synthetic work order.');
    } finally {
      setCreatingWo(false);
    }
  }

  async function handleClearDemo() {
    setClearing(true);
    setError(null);
    try {
      await api.resetDemo();
      onCleared();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear synthetic demo data.');
    } finally {
      setClearing(false);
    }
  }

  function jumpToPage(path: string) {
    onClose();
    navigate(path);
  }

  const recurringLive = summary?.prevention_impact?.repeat_complaints ?? summary?.recurring_complaints ?? 0;
  const avoidedSim = summary?.prevention_impact?.estimated_complaints_avoided ?? 0;
  const reductionSimPct = summary?.prevention_impact?.estimated_repeat_reduction_pct ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-6">
      <div className="w-full max-w-4xl rounded-xl border border-slate-700/90 bg-[#0B1526] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4 bg-[#08101E]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300 font-medium">
              <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span>FICTIONAL DEMONSTRATION SCENARIO</span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="text-slate-400">{wardShort} · Persisted Temporarily in SQLite</span>
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-white truncate">
              Live AI Investigation &amp; Hackathon Demo Console
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClearDemo}
              disabled={clearing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F192D] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {clearing ? 'Clearing...' : 'Reset Demo Data'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close demo walkthrough"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Judge Mode Top Navigation Tabs + Scenario Switcher */}
        <div className="border-b border-slate-800 bg-[#0A1323] px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('investigation')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'investigation'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <BrainCircuit className="h-3.5 w-3.5" />
              Live Investigation (8 Steps)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('walkthrough')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'walkthrough'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Guided 2-Min Script
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('innovations')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'innovations'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <Presentation className="h-3.5 w-3.5" />
              Innovations
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('comparison')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'comparison'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              Before vs. After
            </button>
          </div>

          {onSwitchScenario && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400 hidden sm:inline">Scenario:</span>
              <select
                value={scenarioKey}
                disabled={switchingScenario}
                onChange={(e) => onSwitchScenario(e.target.value as 'road_water' | 'drain_waste')}
                aria-label="Select fictional demo scenario"
                className="rounded-lg border border-slate-700 bg-[#08101E] px-2.5 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
              >
                <option value="road_water">Ward 14: Potholes + Water Leak</option>
                <option value="drain_waste">Ward 8: Drain Overflow + Waste</option>
              </select>
            </div>
          )}
        </div>

        {/* Step Strip (Investigation Tab Only) */}
        {activeTab === 'investigation' && (
          <div className="border-b border-slate-800 bg-[#0D182B] px-5 py-2.5 overflow-x-auto">
            <div className="flex items-center gap-1.5 min-w-max">
              {STEPS.map((s) => {
                const active = step === s.id;
                const done =
                  step > s.id || (s.id === 7 && recStatus === 'Approved') || (s.id === 8 && Boolean(createdWo));
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStep(s.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white'
                        : done
                        ? 'bg-emerald-950/50 text-emerald-300 border border-emerald-500/30'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    <span className="font-mono-num">{s.id}.</span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-sm text-rose-300">
              {error}
            </div>
          )}

          {/* TAB 1: LIVE AI INVESTIGATION */}
          {activeTab === 'investigation' && (
            <>
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 1. Fictional Citizen Complaints Logged in {wardShort}
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      {demoData.complaints.length} synthetic scenario complaints were inserted into SQLite within a ~100m
                      corridor over {demoData.cluster.time_span_days || 7} days. All records carry the [SYNTHETIC DEMO]
                      label.
                    </p>
                  </div>
                  <SpatialMiniPlot complaints={demoData.complaints} primaryDept={primaryDeptName} />
                  <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0F192D]">
                    {demoData.complaints.map((c) => (
                      <div
                        key={c.id}
                        className="px-4 py-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">
                            <span className="font-mono-num text-xs text-amber-300 mr-2">{c.external_id}</span>
                            {c.title}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                            <span>{c.department_name}</span>
                            <span aria-hidden="true">·</span>
                            <span>{c.location_text}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">
                              {c.latitude?.toFixed(4)}, {c.longitude?.toFixed(4)}
                            </span>
                          </div>
                        </div>
                        <StatusTag value={c.priority} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 2. Repeated Failures Detected ({primaryDeptName})
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      Concept-augmented TF-IDF + spatial-temporal DBSCAN flags {primaryComplaints.length} recurring
                      tickets reopening at the exact same corridor within days.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {primaryComplaints.map((c) => (
                      <div key={c.id} className="rounded-xl border border-slate-800 bg-[#0F192D] p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono-num font-semibold text-blue-300">{c.external_id}</span>
                          <StatusTag value={c.status} />
                        </div>
                        <div className="text-sm font-medium text-white">{c.title}</div>
                        <p className="text-xs text-slate-400 leading-relaxed">{c.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 3. Cross-Department Correlation: {primaryDeptName} ↔ {secondaryDeptName}
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      Traditional intake separates {primaryDeptName} from {secondaryDeptName}. CivicPulse AI connects{' '}
                      {secondaryComplaints.length} co-located complaints just meters away from the recurring failure.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-800 bg-[#0F192D] p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-blue-300">
                        <Layers className="h-4 w-4" />
                        {primaryDeptName} ({primaryComplaints.length} tickets)
                      </div>
                      {primaryComplaints.slice(0, 2).map((c) => (
                        <div key={c.id} className="border-t border-slate-800 pt-2.5 text-xs">
                          <div className="font-medium text-slate-100">
                            {c.external_id} · {c.location_text}
                          </div>
                          <div className="text-slate-400 mt-0.5">{c.title}</div>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl border border-blue-500/30 bg-blue-950/20 p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                        <Droplets className="h-4 w-4" />
                        {secondaryDeptName} ({secondaryComplaints.length} co-located tickets)
                      </div>
                      {secondaryComplaints.map((c) => (
                        <div key={c.id} className="border-t border-slate-800/80 pt-2.5 text-xs">
                          <div className="font-medium text-slate-100">
                            {c.external_id} · {c.location_text}
                          </div>
                          <div className="text-slate-300 mt-0.5">{c.description}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 flex items-start gap-3">
                    <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs sm:text-sm text-slate-200">
                      <span className="font-semibold text-amber-200">Hypothesis — Requires Human Verification: </span>
                      AI infers probabilistic correlation from grievance text, proximity, and timing. Field engineers
                      must verify on site before structural work.
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0F192D] p-5 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="text-xs text-amber-300 font-medium">{demoData.root_cause.verification_status}</div>
                        <h3 className="mt-1 text-lg font-bold text-white">{demoData.root_cause.hypothesis_title}</h3>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#08101E] px-4 py-2.5 shrink-0">
                        <div className="text-xs text-slate-400">Confidence Score</div>
                        <div className="font-mono-num text-xl font-bold text-blue-300">
                          {Math.round(demoData.root_cause.confidence_score * 100)}%
                        </div>
                      </div>
                    </div>
                    <p className="text-sm text-slate-300 leading-relaxed">{demoData.root_cause.hypothesis_description}</p>
                    <div className="text-xs text-slate-400">
                      Departments Involved:{' '}
                      <span className="text-slate-200 font-medium">
                        {demoData.root_cause.departments_involved.join(' · ')}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 5. Supporting Evidence &amp; 6-Stage Explainable Graph
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      Trace how the AI moves from Complaints → Similarity Detection → Cross-Dept Correlation →
                      Root-Cause Hypothesis → Evidence → Preventive Action.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      {
                        stage: '1. Complaints',
                        desc: `${demoData.complaints.length} reports in ${wardShort.split('·')[0].trim()}`,
                      },
                      {
                        stage: '2. Similarity',
                        desc: `${Math.round(demoData.cluster.avg_similarity * 100)}% semantic/geo match`,
                      },
                      {
                        stage: '3. Cross-Dept',
                        desc: `${primaryDeptName.split('&')[0].trim()} ↔ ${secondaryDeptName.split(' ')[0]}`,
                      },
                      {
                        stage: '4. Hypothesis',
                        desc: `${Math.round(demoData.root_cause.confidence_score * 100)}% AI confidence`,
                      },
                      {
                        stage: '5. Evidence',
                        desc: `${demoData.root_cause.supporting_evidence.length} proof points`,
                      },
                      {
                        stage: '6. Action',
                        desc: 'Joint preventive dispatch',
                      },
                    ].map((item, idx) => (
                      <div
                        key={item.stage}
                        className={`rounded-lg border p-3 text-xs ${
                          idx === 3
                            ? 'border-amber-500/40 bg-amber-950/20 text-amber-100'
                            : idx === 5
                            ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-100'
                            : 'border-slate-800 bg-[#0F192D] text-slate-200'
                        }`}
                      >
                        <div className="font-mono-num text-[11px] text-blue-300 mb-1">{item.stage}</div>
                        <div className="font-medium leading-snug">{item.desc}</div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0F192D] p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-400">Supporting Evidence Captured</div>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-200 list-disc pl-5">
                      {demoData.root_cause.supporting_evidence.map((ev, i) => (
                        <li key={i}>{ev}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {step === 6 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 6. AI Recommends a Joint Preventive Intervention
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      Instead of repeating temporary fixes in isolated queues, CivicPulse AI proposes a coordinated{' '}
                      {demoData.recommendation.target_department} intervention.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0F192D] p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-400">
                        {demoData.recommendation.target_department} · {demoData.recommendation.priority} Priority
                      </span>
                      <StatusTag value={recStatus} />
                    </div>
                    <div className="text-base font-semibold text-white">{demoData.recommendation.title}</div>
                    <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-300 bg-[#08101E] rounded-lg border border-slate-800 p-3.5 leading-relaxed">
                      {demoData.recommendation.action_plan}
                    </pre>
                    <div className="text-xs text-blue-300">{demoData.recommendation.estimated_impact}</div>
                  </div>
                </div>
              )}

              {step === 7 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 7. Human Verification &amp; Recommendation Approval
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      Approve this synthetic recommendation directly in SQLite to unlock preventive work order dispatch.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0F192D] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-white">{demoData.recommendation.title}</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Target: {demoData.recommendation.target_department}
                        </div>
                      </div>
                      <StatusTag value={recStatus} />
                    </div>

                    {recStatus === 'Approved' ? (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 p-3.5 flex items-center gap-2 text-sm text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        Recommendation approved and saved to SQLite. Proceed to Step 8 to dispatch the work order.
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApprove}
                        disabled={approving}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                        {approving ? 'Approving...' : 'Approve Joint Preventive Recommendation'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {step === 8 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Step 8. Dispatch Preventive Work Order to SQLite
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                      Create a trackable preventive work order linked to the synthetic root cause and joint teams.
                    </p>
                  </div>

                  {createdWo ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-5 space-y-4">
                      <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                        <CheckCircle2 className="h-5 w-5" />
                        Work Order {createdWo.work_order_code} Saved to SQLite
                      </div>
                      <div className="text-sm text-white font-medium">{createdWo.title}</div>
                      <div className="text-xs text-slate-300">
                        Assigned: {createdWo.assigned_department} · Priority: {createdWo.priority} · Status:{' '}
                        {createdWo.status}
                      </div>
                      <div className="flex flex-wrap gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => jumpToPage('/preventive-actions')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
                        >
                          <ClipboardCheck className="h-4 w-4" />
                          Track in Preventive Actions
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToPage('/root-causes')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F192D] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          <GitBranch className="h-4 w-4" />
                          Open Root Cause Center
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToPage('/hotspot-map')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F192D] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          <MapPin className="h-4 w-4" />
                          View on Hotspot Map
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-800 bg-[#0F192D] p-5 space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Assigned Department</label>
                        <select
                          value={woDept}
                          onChange={(e) => setWoDept(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                        >
                          <option value={demoData.recommendation.target_department}>
                            {demoData.recommendation.target_department} (Joint)
                          </option>
                          <option value={primaryDeptName}>{primaryDeptName}</option>
                          <option value={secondaryDeptName}>{secondaryDeptName}</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Field Instructions &amp; Notes
                        </label>
                        <textarea
                          rows={2}
                          value={woNotes}
                          onChange={(e) => setWoNotes(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleCreateWorkOrder}
                        disabled={creatingWo}
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                      >
                        <Wrench className="h-4 w-4" />
                        {creatingWo ? 'Dispatching...' : 'Create Preventive Work Order'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 2: GUIDED 2-MINUTE WALKTHROUGH */}
          {activeTab === 'walkthrough' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-500/25 bg-blue-950/20 p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-white">2-Minute Judge Presentation Script</h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Four timed beats covering live database metrics, cross-department AI inference, explainability, and
                    closed-loop prevention.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('investigation')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  Open Live Investigation
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {PITCH_SCRIPT.map((beat) => (
                  <div
                    key={beat.window}
                    className="rounded-xl border border-slate-800 bg-[#0F192D] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-xs font-semibold text-blue-300">{beat.window}</span>
                        <span className="text-[11px] text-slate-400">Timed Cue</span>
                      </div>
                      <h4 className="text-sm font-semibold text-white">{beat.title}</h4>
                      <p className="text-xs text-slate-300 leading-relaxed">{beat.talkingPoint}</p>
                    </div>
                    <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-emerald-300/90 truncate">{beat.highlight}</span>
                      <button
                        type="button"
                        onClick={() => jumpToPage(beat.targetPath)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
                      >
                        {beat.targetLabel} <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: KEY INNOVATION POINTS */}
          {activeTab === 'innovations' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-white">Core Engineering &amp; AI Innovations</h3>
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                  Runs locally on Python TF-IDF, spatial-temporal DBSCAN, Express/FastAPI, and SQLite with zero external
                  API dependencies.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {INNOVATION_PILLARS.map((item) => (
                  <div key={item.badge} className="rounded-xl border border-slate-800 bg-[#0F192D] p-4 space-y-2">
                    <div className="font-mono-num text-xs font-semibold text-blue-300">{item.badge}</div>
                    <h4 className="text-sm font-semibold text-white">{item.title}</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">{item.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: BEFORE VS. AFTER COMPARISON */}
          {activeTab === 'comparison' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Before vs. After: Reactive Queue vs. CivicPulse Preventive Intelligence
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Anchored to live SQLite metrics ({summary?.total_complaints ?? '500+'} complaints) and labeled
                    simulated avoidance estimates.
                  </p>
                </div>
                <span className="font-mono-num text-[11px] text-amber-300 border border-amber-500/30 bg-amber-950/30 px-2 py-0.5 rounded self-start">
                  SIMULATED IMPACT LABELED
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-rose-500/25 bg-rose-950/15 p-5 space-y-3">
                  <div className="text-xs font-semibold text-rose-300">BEFORE · Siloed Reactive Ticketing</div>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-slate-300 list-disc pl-4">
                    <li>
                      <strong className="text-white">{recurringLive} recurring complaints</strong> treated as isolated
                      tickets across separate departmental queues.
                    </li>
                    <li>
                      Field crews patch surface symptoms without visibility into co-located water seepage or adjacent
                      waste dumping.
                    </li>
                    <li>No explainable root-cause hypothesis, similarity scoring, or confidence breakdown.</li>
                    <li>Repeated SLA escalations and wasted repair budgets.</li>
                  </ul>
                </div>

                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-5 space-y-3">
                  <div className="text-xs font-semibold text-emerald-300">
                    AFTER · CivicPulse Preventive Intelligence
                  </div>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-slate-200 list-disc pl-4">
                    <li>
                      Detects <strong className="text-white">{summary?.ai_clusters ?? 12}+ clusters</strong> and{' '}
                      <strong className="text-white">
                        {summary?.cross_department_correlations ?? 1}+ cross-department links
                      </strong>{' '}
                      across Roads, Water, Drainage, and Electricity.
                    </li>
                    <li>
                      6-stage graph connects Complaints → Similarity → Cross-Dept Link → Hypothesis → Evidence → Action.
                    </li>
                    <li>Engineers verify hypotheses and dispatch joint preventive work orders with field completion checks.</li>
                    <li>
                      <span className="text-amber-300 font-medium">[Simulated Estimate]</span> Potentially avoids{' '}
                      <strong className="text-emerald-300 font-mono-num">~{avoidedSim} repeat complaints</strong> (
                      <strong className="text-emerald-300 font-mono-num">{reductionSimPct}% reduction</strong>) from
                      active &amp; proposed interventions.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        {activeTab === 'investigation' ? (
          <div className="flex items-center justify-between border-t border-slate-800 bg-[#08101E] px-5 py-3.5">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F192D] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              <ChevronLeft className="h-4 w-4" />
              Previous Step
            </button>

            <div className="text-xs font-mono-num text-slate-400">
              Step {step} of {STEPS.length}
            </div>

            {step < STEPS.length ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEPS.length, s + 1))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
              >
                Next Step
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => jumpToPage('/root-causes')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/20 px-3.5 py-2 text-xs font-medium text-blue-300 hover:bg-blue-600/30 whitespace-nowrap"
              >
                Open Root Cause Center
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between border-t border-slate-800 bg-[#08101E] px-5 py-3.5">
            <span className="text-xs text-slate-400">
              Fictional {wardShort} scenario persisted in SQLite · Click Reset Demo Data anytime to restore baseline.
            </span>
            <button
              type="button"
              onClick={() => jumpToPage('/')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0"
            >
              View Impact Dashboard
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
