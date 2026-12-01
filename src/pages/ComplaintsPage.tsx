import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, Plus, Search, X } from 'lucide-react';
import { api } from '../services/api';
import type { Complaint } from '../types';
import { StatusTag } from '../components/StatusTag';

interface ComplaintsPageProps {
  onMutated: () => void;
}

const DEFAULT_DEPARTMENTS = [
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

const STATUS_OPTIONS = ['Pending', 'In Progress', 'Resolved', 'Escalated'];
const PRIORITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'];

export function ComplaintsPage({ onMutated }: ComplaintsPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [total, setTotal] = useState(0);
  const [departments, setDepartments] = useState<string[]>(DEFAULT_DEPARTMENTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [deptFilter, setDeptFilter] = useState(() => searchParams.get('department') || 'All');
  const [wardFilter, setWardFilter] = useState(() => searchParams.get('ward') || 'All');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || 'All');
  const [recurringOnly, setRecurringOnly] = useState(() => searchParams.get('recurring') === 'true');
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  // Add complaint modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    department_name: 'Roads & Bridges',
    category: '',
    priority: 'High',
    ward: '',
    location_text: '',
    latitude: '',
    longitude: '',
    citizen_name: '',
  });

  // View/Edit complaint modal
  const [selected, setSelected] = useState<Complaint | null>(null);
  const [editStatus, setEditStatus] = useState('Pending');
  const [editPriority, setEditPriority] = useState('Medium');
  const [editDept, setEditDept] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    const qDept = searchParams.get('department');
    const qWard = searchParams.get('ward');
    const qRec = searchParams.get('recurring');
    const qSearch = searchParams.get('search');
    if (qDept) setDeptFilter(qDept);
    if (qWard) setWardFilter(qWard);
    if (qRec === 'true') setRecurringOnly(true);
    if (qSearch !== null) setSearch(qSearch);
  }, [searchParams]);

  const loadComplaints = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getComplaints({
        search: search || undefined,
        department: deptFilter,
        ward: wardFilter !== 'All' ? wardFilter : undefined,
        status: statusFilter,
        recurring: recurringOnly || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setComplaints(res.items);
      setTotal(res.total);
      if (res.departments.length > 0) {
        setDepartments(Array.from(new Set([...DEFAULT_DEPARTMENTS, ...res.departments])).sort());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load complaints.');
    } finally {
      setLoading(false);
    }
  }, [search, deptFilter, wardFilter, statusFilter, recurringOnly, page]);

  useEffect(() => {
    setPage(0);
  }, [search, deptFilter, wardFilter, statusFilter, recurringOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadComplaints();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadComplaints]);

  async function handleInspect(id: number) {
    setEditError(null);
    try {
      const detail = await api.getComplaint(id);
      setSelected(detail);
      setEditStatus(detail.status);
      setEditPriority(detail.priority);
      setEditDept(detail.department_name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load complaint details.');
    }
  }

  async function handleCreateComplaint(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (form.title.trim().length < 3) {
      setFormError('Title must be at least 3 characters.');
      return;
    }
    if (form.description.trim().length < 5) {
      setFormError('Description must be at least 5 characters.');
      return;
    }

    const latVal = form.latitude.trim() ? Number(form.latitude) : null;
    const lngVal = form.longitude.trim() ? Number(form.longitude) : null;
    if (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) {
      setFormError('Latitude must be a valid number between -90 and 90.');
      return;
    }
    if (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180)) {
      setFormError('Longitude must be a valid number between -180 and 180.');
      return;
    }
    if ((latVal === null) !== (lngVal === null)) {
      setFormError('Please provide both latitude and longitude together, or leave both empty.');
      return;
    }

    setSubmitting(true);
    try {
      await api.createComplaint({
        title: form.title.trim(),
        description: form.description.trim(),
        department_name: form.department_name,
        category: form.category.trim() || undefined,
        priority: form.priority,
        ward: form.ward.trim() || undefined,
        location_text: form.location_text.trim() || undefined,
        latitude: latVal,
        longitude: lngVal,
        citizen_name: form.citizen_name.trim() || undefined,
      });
      setShowAddModal(false);
      setForm({
        title: '',
        description: '',
        department_name: 'Roads & Bridges',
        category: '',
        priority: 'High',
        ward: '',
        location_text: '',
        latitude: '',
        longitude: '',
        citizen_name: '',
      });
      await loadComplaints();
      onMutated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save complaint.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await api.updateComplaint(selected.id, {
        status: editStatus,
        priority: editPriority,
        department_name: editDept,
      });
      setSelected({ ...selected, ...updated });
      await loadComplaints();
      onMutated();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update complaint.');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Complaints Registry</h1>
          <p className="mt-1 text-sm text-slate-400">
            Search, filter, log new municipal complaints, and update resolution status in SQLite.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Add Complaint
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ID, title, description, ward, or location..."
            className="w-full rounded-lg border border-slate-700 bg-[#08101E] pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by department"
            className="rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="All">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="All">All Statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recurringOnly}
              onChange={(e) => setRecurringOnly(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-blue-600 focus:ring-blue-500"
            />
            Recurring only
          </label>

          {wardFilter !== 'All' && (
            <button
              type="button"
              onClick={() => {
                setWardFilter('All');
                const next = new URLSearchParams(searchParams);
                next.delete('ward');
                setSearchParams(next);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-950/35 px-3 py-2 text-xs font-medium text-blue-200 hover:bg-blue-900/50"
            >
              <span>Ward: {wardFilter}</span>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-800/80 text-xs text-slate-400">
          <span className="font-mono-num">
            Showing {total === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}{' '}
            complaints
          </span>
          {total > PAGE_SIZE && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                className="rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-mono-num text-slate-300">
                Page {page + 1} / {Math.max(1, Math.ceil(total / PAGE_SIZE))}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => (p + 1) * PAGE_SIZE < total ? p + 1 : p)}
                disabled={(page + 1) * PAGE_SIZE >= total}
                className="rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                <th className="py-3 px-5">ID</th>
                <th className="py-3 px-4">Complaint</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Location / Ward</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Reported</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="py-3.5 px-5">
                      <div className="h-4 rounded bg-slate-800/80 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : complaints.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-400">
                    No matching complaints found. Adjust your filters or add a new complaint.
                  </td>
                </tr>
              ) : (
                complaints.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-5 font-mono-num text-xs text-slate-300 whitespace-nowrap">
                      {c.external_id || `#${c.id}`}
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-medium text-slate-100 truncate">{c.title}</div>
                      <div className="text-xs text-slate-400 truncate">
                        {c.is_recurring ? 'Recurring pattern · ' : ''}
                        {c.cluster_id ? `Cluster #${c.cluster_id}` : 'Unclustered'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{c.department_name}</td>
                    <td className="py-3 px-4 text-slate-400 max-w-[180px] truncate">
                      {c.ward || c.location_text || 'Unavailable'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusTag value={c.priority} />
                    </td>
                    <td className="py-3 px-4">
                      <StatusTag value={c.status} />
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {c.reported_at.slice(0, 10)}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleInspect(c.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#08101E] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/50 hover:text-blue-300 transition-colors"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View / Edit
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Complaint Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#0F192D] shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h2 className="text-base font-semibold text-white">Log New Citizen Complaint</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateComplaint} className="p-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Complaint Title *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g., Recurring pothole and water seepage at 12th Main Junction"
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Detailed Description *</label>
                <textarea
                  required
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Describe the issue, severity, and any recurring history..."
                  className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Department *</label>
                  <select
                    value={form.department_name}
                    onChange={(e) => setForm({ ...form, department_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Priority</label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Ward / Zone</label>
                  <input
                    type="text"
                    value={form.ward}
                    onChange={(e) => setForm({ ...form, ward: e.target.value })}
                    placeholder="e.g., Ward 4 - Indiranagar Link"
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Location / Landmark</label>
                  <input
                    type="text"
                    value={form.location_text}
                    onChange={(e) => setForm({ ...form, location_text: e.target.value })}
                    placeholder="e.g., 12th Main Junction"
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Latitude (optional)</label>
                  <input
                    type="text"
                    value={form.latitude}
                    onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                    placeholder="e.g., 12.9718"
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white font-mono-num focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Longitude (optional)</label>
                  <input
                    type="text"
                    value={form.longitude}
                    onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                    placeholder="e.g., 77.6412"
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white font-mono-num focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Citizen Name</label>
                  <input
                    type="text"
                    value={form.citizen_name}
                    onChange={(e) => setForm({ ...form, citizen_name: e.target.value })}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Save Complaint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View / Edit Complaint Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#0F192D] shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <div>
                <span className="font-mono-num text-xs text-blue-400">
                  {selected.external_id || `#${selected.id}`}
                </span>
                <h2 className="text-base font-semibold text-white mt-0.5">{selected.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                <span>Reported {selected.reported_at.slice(0, 10)}</span>
                <span aria-hidden="true">·</span>
                <span>{selected.ward || 'No ward'}</span>
                <span aria-hidden="true">·</span>
                <span>{selected.location_text || 'No landmark'}</span>
                {selected.citizen_name && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>By {selected.citizen_name}</span>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#08101E] p-3.5 text-sm text-slate-200 leading-relaxed">
                {selected.description}
              </div>

              <div className="text-xs text-slate-400 font-mono-num">
                Coordinates:{' '}
                {selected.latitude !== null && selected.longitude !== null
                  ? `${selected.latitude}, ${selected.longitude}`
                  : 'Unavailable (not provided in source record)'}
              </div>

              {selected.cluster && (
                <div className="rounded-lg border border-blue-500/25 bg-blue-950/20 p-3.5">
                  <div className="text-xs font-semibold text-blue-300">
                    Assigned AI Cluster: {selected.cluster.cluster_label}
                  </div>
                  <p className="mt-1 text-xs text-slate-300">{selected.cluster.summary}</p>
                </div>
              )}

              {selected.similar_complaints && selected.similar_complaints.length > 0 && (
                <div className="rounded-lg border border-slate-800 bg-[#08101E] p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-300">
                    Smart Complaint Detection · Related Complaints ({selected.similar_complaints.length})
                  </div>
                  <div className="divide-y divide-slate-800/70">
                    {selected.similar_complaints.map((sim) => (
                      <div key={sim.id} className="py-2 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => handleInspect(sim.id)}
                            className="text-left text-xs font-medium text-blue-300 hover:text-blue-200 truncate block max-w-full"
                          >
                            <span className="font-mono-num text-slate-400 mr-1.5">
                              {sim.external_id || `#${sim.id}`}
                            </span>
                            {sim.title}
                          </button>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {sim.department_name}
                            {sim.match_reasons.length > 0 ? ` · ${sim.match_reasons.join(' · ')}` : ''}
                          </div>
                        </div>
                        <span className="font-mono-num text-xs font-semibold text-emerald-300 shrink-0">
                          {Math.round(sim.similarity_score * 100)}% match
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveEdit} className="space-y-4 pt-3 border-t border-slate-800">
                <h3 className="text-sm font-semibold text-white">Update Status & Assignment</h3>
                {editError && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                    {editError}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Status</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Priority</label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                    >
                      {PRIORITY_OPTIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Department</label>
                    <select
                      value={editDept}
                      onChange={(e) => setEditDept(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                    >
                      {Array.from(new Set([...departments, editDept].filter(Boolean))).map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
