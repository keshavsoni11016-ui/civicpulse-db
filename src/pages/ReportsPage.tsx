import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Award, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { api } from '../services/api';
import type { DatasetStatus, ReportsSummary } from '../types';

interface ReportsPageProps {
  refreshSignal: number;
  onDataUpdated: () => void;
}

export function ReportsPage({ refreshSignal, onDataUpdated }: ReportsPageProps) {
  const [report, setReport] = useState<ReportsSummary | null>(null);
  const [datasetStatus, setDatasetStatus] = useState<DatasetStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const complaintsFileRef = useRef<HTMLInputElement | null>(null);
  const gtFileRef = useRef<HTMLInputElement | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rep, ds] = await Promise.all([api.getReportsSummary(), api.getDatasetStatus()]);
      setReport(rep);
      setDatasetStatus(ds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports, refreshSignal]);

  async function handleCsvUpload(type: 'complaints' | 'ground_truth', e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadMsg(null);
    try {
      const text = await file.text();
      const res = await api.uploadDatasetCsv(type, text);
      if (type === 'complaints') {
        setUploadMsg(
          `Saved ${res.saved_to} and imported ${res.import_result?.imported ?? 0} rows (${
            res.import_result?.skipped_duplicates ?? 0
          } duplicates skipped).`
        );
      } else {
        setUploadMsg(`Saved ${res.saved_to} for clustering evaluation.`);
      }
      await loadReports();
      onDataUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      e.target.value = '';
    }
  }

  const [exporting, setExporting] = useState(false);

  async function handleExportCsv() {
    setExporting(true);
    setError(null);
    try {
      const res = await fetch(api.getExportUrl());
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'civicpulse_complaints_report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export CSV report.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6 animate-panel-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Executive Reports & Export</h1>
          <p className="mt-1 text-sm text-slate-400">
            Department performance, recurring complaint rates, cluster summaries, and CSV export.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={exporting}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting CSV...' : 'Export Complaints CSV'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}
      {uploadMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-4 py-3 text-sm text-emerald-300">
          {uploadMsg}
        </div>
      )}

      {loading && !report ? (
        <div className="h-64 rounded-xl border border-slate-800 bg-[#0F192D] animate-pulse" />
      ) : (
        report && (
          <>
            {/* Recurring Statistics Summary */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
                <div className="text-xs text-slate-400">Total Logged Grievances</div>
                <div className="mt-2 font-mono-num text-2xl font-bold text-white">{report.total_complaints}</div>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
                <div className="text-xs text-slate-400">Recurring Grievances</div>
                <div className="mt-2 font-mono-num text-2xl font-bold text-rose-300">{report.recurring_total}</div>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
                <div className="text-xs text-slate-400">Recurrence Share</div>
                <div className="mt-2 font-mono-num text-2xl font-bold text-amber-300">
                  {report.total_complaints > 0
                    ? `${Math.round((report.recurring_total / report.total_complaints) * 100)}%`
                    : '0%'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
                <div className="text-xs text-slate-400">Detected Clusters / Hypotheses</div>
                <div className="mt-2 font-mono-num text-2xl font-bold text-blue-300">
                  {report.cluster_summary.length} / {report.root_cause_summary.length}
                </div>
              </div>
            </div>

            {/* Department-Wise Complaints Table */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
              <div className="px-5 py-4 border-b border-slate-800/80">
                <h2 className="text-base font-semibold text-white">Department-Wise Grievance Statistics</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                      <th className="py-3 px-5">Department</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-right">Pending / Open</th>
                      <th className="py-3 px-4 text-right">Resolved</th>
                      <th className="py-3 px-4 text-right">Recurring</th>
                      <th className="py-3 px-5 text-right">Resolution %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {report.department_stats.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-sm text-slate-400">
                          No complaints in database.
                        </td>
                      </tr>
                    ) : (
                      report.department_stats.map((row) => {
                        const rate = row.total > 0 ? Math.round((row.resolved / row.total) * 100) : 0;
                        return (
                          <tr key={row.department} className="hover:bg-slate-800/30">
                            <td className="py-3 px-5 font-medium text-slate-100">{row.department}</td>
                            <td className="py-3 px-4 text-right font-mono-num text-slate-200">{row.total}</td>
                            <td className="py-3 px-4 text-right font-mono-num text-amber-300">{row.pending}</td>
                            <td className="py-3 px-4 text-right font-mono-num text-emerald-300">{row.resolved}</td>
                            <td className="py-3 px-4 text-right font-mono-num text-rose-300">{row.recurring}</td>
                            <td className="py-3 px-5 text-right font-mono-num text-slate-300">{rate}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Cluster & Root Cause Summary */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
                <h2 className="text-base font-semibold text-white mb-3">Cluster Summary</h2>
                {report.cluster_summary.length === 0 ? (
                  <p className="text-sm text-slate-400">No clusters detected yet. Run AI Analysis.</p>
                ) : (
                  <div className="divide-y divide-slate-800/60">
                    {report.cluster_summary.map((cl) => (
                      <div key={cl.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-200 truncate">{cl.cluster_label}</div>
                          <div className="text-xs text-slate-400">
                            {cl.primary_department} · {cl.ward_focus || 'Multi-ward'}
                          </div>
                        </div>
                        <div className="text-right font-mono-num text-xs text-blue-300 shrink-0">
                          {cl.complaint_count} items ({Math.round(cl.avg_similarity * 100)}%)
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
                <h2 className="text-base font-semibold text-white mb-3">Root-Cause Hypotheses Summary</h2>
                {report.root_cause_summary.length === 0 ? (
                  <p className="text-sm text-slate-400">No root-cause hypotheses generated yet.</p>
                ) : (
                  <div className="divide-y divide-slate-800/60">
                    {report.root_cause_summary.map((rc) => (
                      <div key={rc.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-200 truncate">{rc.hypothesis_title}</div>
                          <div className="text-xs text-slate-400 truncate">
                            {rc.departments_involved.join(' · ')}
                          </div>
                        </div>
                        <div className="font-mono-num text-xs text-amber-300 shrink-0">
                          {Math.round(rc.confidence_score * 100)}% conf.
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Ground-Truth Evaluation Card (Evaluation Only) */}
            {report.ground_truth_evaluation && (
              <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
                <div className="flex items-center gap-2 mb-2">
                  <Award className="h-4 w-4 text-blue-400" />
                  <h2 className="text-base font-semibold text-white">
                    Clustering Evaluation Against output/ground_truth.csv
                  </h2>
                </div>
                <p className="text-xs text-slate-400 mb-4">
                  Used strictly for post-hoc evaluation; ground_truth.csv is never accessed during training or clustering.
                </p>
                {report.ground_truth_evaluation.note ? (
                  <p className="text-sm text-amber-300">{report.ground_truth_evaluation.note}</p>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                    <div>
                      <div className="text-xs text-slate-400">Matched Records</div>
                      <div className="font-mono-num text-lg font-bold text-white">
                        {report.ground_truth_evaluation.matched_records}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Cluster Purity</div>
                      <div className="font-mono-num text-lg font-bold text-emerald-300">
                        {Math.round((report.ground_truth_evaluation.cluster_purity || 0) * 100)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Pairwise Precision</div>
                      <div className="font-mono-num text-lg font-bold text-blue-300">
                        {Math.round((report.ground_truth_evaluation.pairwise_precision || 0) * 100)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Pairwise Recall</div>
                      <div className="font-mono-num text-lg font-bold text-sky-300">
                        {Math.round((report.ground_truth_evaluation.pairwise_recall || 0) * 100)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Pairwise F1</div>
                      <div className="font-mono-num text-lg font-bold text-white">
                        {Math.round((report.ground_truth_evaluation.pairwise_f1 || 0) * 100)}%
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Dataset Management */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <FileSpreadsheet className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-white">Module 1 Dataset Files</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      complaints.csv: {datasetStatus?.complaints_csv_exists ? 'Present' : 'Missing'} · ground_truth.csv:{' '}
                      {datasetStatus?.ground_truth_csv_exists ? 'Present' : 'Missing'} · DB Rows:{' '}
                      {datasetStatus?.db_complaints_count ?? report.total_complaints}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={complaintsFileRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleCsvUpload('complaints', e)}
                  />
                  <input
                    ref={gtFileRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleCsvUpload('ground_truth', e)}
                  />
                  <button
                    type="button"
                    onClick={() => complaintsFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5 text-blue-400" />
                    Upload complaints.csv
                  </button>
                  <button
                    type="button"
                    onClick={() => gtFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#08101E] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5 text-slate-400" />
                    Upload ground_truth.csv
                  </button>
                </div>
              </div>
            </section>
          </>
        )
      )}
    </div>
  );
}
