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
}

export interface DashboardSummary {
  total_complaints: number;
  pending_complaints: number;
  resolved_complaints: number;
  recurring_complaints: number;
  ai_clusters: number;
  root_cause_alerts: number;
  open_work_orders: number;
  department_wise: Array<{ department: string; count: number }>;
  complaint_trends: Array<{ date: string; total: number; recurring: number }>;
  recent_complaints: Complaint[];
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
