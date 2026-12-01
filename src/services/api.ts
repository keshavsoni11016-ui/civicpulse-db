import type {
  AnalysisRunResult,
  ClusterItem,
  Complaint,
  DashboardSummary,
  DatasetStatus,
  RecommendationItem,
  ReportsSummary,
  RootCauseItem,
  WorkOrderItem,
} from '../types';

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '').replace(
  /\/$/,
  ''
);

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.error === 'string') message = body.error;
      else if (body && typeof body.detail === 'string') message = body.detail;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () =>
    request<{ status: string; database: string; complaints_count: number; dataset: DatasetStatus }>('/api/health'),

  getDatasetStatus: () => request<DatasetStatus>('/api/dataset/status'),

  importDataset: () =>
    request<{ status: string; imported: number; skipped_duplicates: number }>('/api/dataset/import', {
      method: 'POST',
    }),

  seedSampleDataset: () =>
    request<{ status: string; generated_rows: number; import_result: { imported: number } }>('/api/dataset/seed-sample', {
      method: 'POST',
    }),

  uploadDatasetCsv: (fileType: 'complaints' | 'ground_truth', csvContent: string) =>
    request<{ saved_to: string; import_result?: { imported: number; skipped_duplicates: number } }>('/api/dataset/upload', {
      method: 'POST',
      body: JSON.stringify({ fileType, csvContent }),
    }),

  getDashboardSummary: () => request<DashboardSummary>('/api/dashboard/summary'),

  getComplaints: (params?: {
    search?: string;
    department?: string;
    status?: string;
    recurring?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.department && params.department !== 'All') qs.set('department', params.department);
    if (params?.status && params.status !== 'All') qs.set('status', params.status);
    if (params?.recurring) qs.set('recurring', 'true');
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ total: number; items: Complaint[]; departments: string[] }>(`/api/complaints${suffix}`);
  },

  getComplaint: (id: number) => request<Complaint>(`/api/complaints/${id}`),

  createComplaint: (payload: {
    title: string;
    description: string;
    department_name: string;
    category?: string;
    priority?: string;
    status?: string;
    location_text?: string;
    ward?: string;
    latitude?: number | null;
    longitude?: number | null;
    citizen_name?: string;
  }) =>
    request<Complaint>('/api/complaints', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateComplaint: (
    id: number,
    payload: {
      status?: string;
      priority?: string;
      department_name?: string;
      location_text?: string;
      ward?: string;
      is_recurring?: boolean;
    }
  ) =>
    request<Complaint>(`/api/complaints/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  runAnalysis: () =>
    request<AnalysisRunResult>('/api/analysis/run', {
      method: 'POST',
    }),

  getClusters: () => request<ClusterItem[]>('/api/clusters'),

  getRootCauses: () => request<RootCauseItem[]>('/api/root-causes'),

  getRecommendations: () => request<RecommendationItem[]>('/api/recommendations'),

  createRecommendation: (payload: {
    root_cause_id?: number | null;
    cluster_id?: number | null;
    title: string;
    action_plan: string;
    target_department: string;
    priority?: string;
    estimated_impact?: string;
  }) =>
    request<RecommendationItem>('/api/recommendations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  decideRecommendation: (id: number, action: 'approve' | 'reject') =>
    request<RecommendationItem>(`/api/recommendations/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  getWorkOrders: () => request<WorkOrderItem[]>('/api/work-orders'),

  createWorkOrder: (payload: {
    recommendation_id?: number | null;
    root_cause_id?: number | null;
    title: string;
    description: string;
    assigned_department: string;
    priority?: string;
    due_date?: string;
    notes?: string;
  }) =>
    request<WorkOrderItem>('/api/work-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWorkOrder: (
    id: number,
    payload: {
      status?: string;
      assigned_department?: string;
      priority?: string;
      notes?: string;
      due_date?: string;
    }
  ) =>
    request<WorkOrderItem>(`/api/work-orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getReportsSummary: () => request<ReportsSummary>('/api/reports/summary'),

  getExportUrl: () => `${API_BASE}/api/reports/export`,
};
