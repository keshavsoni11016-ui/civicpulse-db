export interface DatasetStatus {
  complaints_csv_exists: boolean;
  ground_truth_csv_exists: boolean;
  complaints_csv_path?: string;
  ground_truth_csv_path?: string;
  csv_columns?: string[];
  csv_row_count?: number;
  missing_files?: string[];
  db_complaints_count?: number;
}

export interface SimilarComplaint {
  id: number;
  external_id: string | null;
  title: string;
  department_name: string;
  ward: string | null;
  status: string;
  reported_at: string;
  similarity_score: number;
  text_similarity: number;
  distance_km: number | null;
  match_reasons: string[];
}

export interface Complaint {
  id: number;
  external_id: string | null;
  title: string;
  description: string;
  department_id: number | null;
  department_name: string;
  category: string | null;
  status: 'Pending' | 'In Progress' | 'Resolved' | 'Escalated' | string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical' | string;
  location_text: string | null;
  ward: string | null;
  latitude: number | null;
  longitude: number | null;
  citizen_name: string | null;
  reported_at: string;
  is_recurring: boolean;
  cluster_id: number | null;
  created_at: string;
  updated_at: string;
  cluster?: {
    id: number;
    cluster_label: string;
    summary: string;
    primary_department?: string;
    avg_similarity?: number;
  } | null;
  similar_complaints?: SimilarComplaint[];
}

export interface HighRiskArea {
  ward: string;
  total: number;
  recurring: number;
  escalated: number;
  risk_level: 'High' | 'Medium' | 'Low' | string;
  risk_score: number;
  primary_department: string;
}

export interface ActivityEvent {
  type: 'work_order' | 'recommendation' | 'root_cause' | 'complaint' | string;
  title: string;
  detail: string;
  timestamp: string;
}

export interface AiInsightSummary {
  id: number;
  hypothesis_title: string;
  confidence_score: number;
  departments_involved: string[];
  verification_status: string;
  related_count: number;
}

export interface PreventionImpactSummary {
  repeat_complaints: number;
  recurring_hotspots: number;
  high_risk_areas: number;
  preventive_actions_total: number;
  approved_preventive_actions: number;
  active_work_orders: number;
  completed_work_orders: number;
  estimated_complaints_avoided: number;
  estimated_repeat_reduction_pct: number;
  is_simulated_estimate: boolean;
  methodology_note: string;
}

export interface DashboardSummary {
  total_complaints: number;
  pending_complaints: number;
  resolved_complaints: number;
  recurring_complaints: number;
  repeat_complaint_pct?: number;
  ai_clusters: number;
  cross_department_correlations?: number;
  root_cause_alerts: number;
  open_work_orders: number;
  high_risk_count?: number;
  departments_list?: string[];
  active_filters?: { days: string; department: string };
  prevention_impact?: PreventionImpactSummary;
  department_wise: Array<{ department: string; count: number }>;
  ward_distribution?: Array<{ ward: string; total: number; recurring: number; resolved: number }>;
  high_risk_areas?: HighRiskArea[];
  complaint_trends: Array<{ date: string; total: number; resolved?: number; recurring: number }>;
  recent_complaints: Complaint[];
  priority_alerts?: Complaint[];
  recent_activity?: ActivityEvent[];
  latest_ai_insights?: AiInsightSummary[];
  dataset: DatasetStatus;
}

export interface ClusterItem {
  id: number;
  cluster_label: string;
  summary: string;
  primary_department: string;
  related_departments: string[];
  keywords: string[];
  complaint_count: number;
  avg_similarity: number;
  ward_focus: string | null;
  center_lat: number | null;
  center_lng: number | null;
  time_span_days: number;
  created_at: string;
  sample_complaints: Complaint[];
}

export interface RootCauseItem {
  id: number;
  cluster_id: number | null;
  hypothesis_title: string;
  hypothesis_description: string;
  departments_involved: string[];
  supporting_evidence: string[];
  related_complaint_ids: number[];
  related_complaints: Complaint[];
  confidence_score: number;
  recommended_investigation: string;
  verification_status: string;
  created_at: string;
}

export interface LinkedComplaintPreview {
  id: number;
  external_id: string | null;
  title: string;
  department_name: string;
  status: string;
}

export interface RecommendationItem {
  id: number;
  root_cause_id: number | null;
  cluster_id: number | null;
  title: string;
  action_plan: string;
  target_department: string;
  priority: string;
  estimated_impact: string | null;
  status: 'Proposed' | 'Approved' | 'Rejected' | string;
  reviewed_at: string | null;
  created_at: string;
  root_cause_title?: string | null;
  confidence_score?: number | null;
  related_complaints?: LinkedComplaintPreview[];
}

export interface WorkOrderItem {
  id: number;
  work_order_code: string;
  recommendation_id: number | null;
  root_cause_id: number | null;
  title: string;
  description: string;
  assigned_department: string;
  priority: string;
  status: 'Open' | 'Assigned' | 'In Progress' | 'Completed' | 'Cancelled' | string;
  due_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnalysisRunResult {
  status: string;
  engine: string;
  complaints_analyzed: number;
  recurring_flagged?: number;
  clusters_detected: number;
  root_causes_generated: number;
  recommendations_generated: number;
  analyzed_at?: string;
  message?: string;
}

export interface SmartMatchPair {
  complaint_a: Complaint;
  complaint_b: Complaint;
  similarity_score: number;
  text_similarity: number;
  distance_km: number | null;
  cross_department: boolean;
  shared_keywords: string[];
}

export interface CrossDepartmentLink {
  dept_a: string;
  dept_b: string;
  cluster_count: number;
  shared_complaints: number;
  avg_similarity: number;
  wards: string[];
  insight: string;
  related_complaint_ids: number[];
}

export interface RepeatPrediction {
  area: string;
  primary_department: string;
  departments: string[];
  risk_level: 'High' | 'Medium' | 'Low' | string;
  risk_score: number;
  total_complaints: number;
  recurring_complaints: number;
  unresolved_complaints: number;
  cluster_count: number;
  factors: string[];
  related_complaint_ids: number[];
}

export interface CausalGraphNode {
  id: string;
  step: number;
  kind: 'complaint' | 'departments' | 'infrastructure' | 'hypothesis' | 'solution' | string;
  stage_label?: string;
  title: string;
  subtitle: string;
  departments: string[];
  metric_label: string;
  description: string;
  evidence: string[];
  why_generated?: string;
  complaints: Complaint[];
}

export interface CausalGraphEdge {
  from: string;
  to: string;
  label: string;
  signal_type?: string;
  evidence_detail?: string;
  strength_score?: number;
}

export interface CausalGraphTimelineItem {
  id: number;
  external_id: string | null;
  title: string;
  department_name: string;
  reported_at: string;
  status: string;
  priority: string;
  is_recurring: boolean;
}

export interface CausalGraphHotspotPoint {
  id: number;
  external_id: string | null;
  title: string;
  department_name: string;
  latitude: number;
  longitude: number;
  status: string;
  priority: string;
}

export interface CausalGraph {
  root_cause_id: number;
  hypothesis_title: string;
  confidence_score: number;
  confidence_breakdown?: {
    text_cohesion: number;
    spatial_proximity: number;
    temporal_density: number;
    cross_dept_signal: number;
  };
  verification_status: string;
  departments_involved: string[];
  why_generated: string;
  ward_focus?: string;
  recommendation_id?: number | null;
  recommendation_status?: string | null;
  work_order_id?: number | null;
  work_order_code?: string | null;
  work_order_status?: string | null;
  timeline?: CausalGraphTimelineItem[];
  hotspot_points?: CausalGraphHotspotPoint[];
  nodes: CausalGraphNode[];
  edges: CausalGraphEdge[];
}

export interface AiIntelligenceData {
  smart_matches: SmartMatchPair[];
  cross_department_links: CrossDepartmentLink[];
  repeat_predictions: RepeatPrediction[];
  causal_graphs: CausalGraph[];
}

export interface DemoScenarioResult {
  status: string;
  scenario?: 'road_water' | 'drain_waste' | string;
  is_synthetic: boolean;
  label: string;
  complaints: Complaint[];
  cluster: ClusterItem;
  root_cause: RootCauseItem;
  recommendation: RecommendationItem;
}

export interface ReportsSummary {
  department_stats: Array<{
    department: string;
    total: number;
    resolved: number;
    pending: number;
    recurring: number;
  }>;
  total_complaints: number;
  recurring_total: number;
  cluster_summary: Array<{
    id: number;
    cluster_label: string;
    primary_department: string;
    complaint_count: number;
    avg_similarity: number;
    ward_focus: string | null;
  }>;
  root_cause_summary: Array<{
    id: number;
    hypothesis_title: string;
    confidence_score: number;
    departments_involved: string[];
    verification_status: string;
  }>;
  ground_truth_evaluation: {
    matched_records: number;
    total_ground_truth?: number;
    cluster_purity?: number;
    pairwise_precision?: number;
    pairwise_recall?: number;
    pairwise_f1?: number;
    adjusted_rand_index?: number | null;
    note?: string;
  } | null;
}
