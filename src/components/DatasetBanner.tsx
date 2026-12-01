import React, { useRef, useState } from 'react';
import { AlertTriangle, Database, Upload } from 'lucide-react';
import { api } from '../services/api';
import type { DatasetStatus } from '../types';

interface DatasetBannerProps {
  dataset?: DatasetStatus;
  totalComplaints: number;
  onDataUpdated: () => void;
}

export function DatasetBanner({ dataset, totalComplaints, onDataUpdated }: DatasetBannerProps) {
  const [loadingSample, setLoadingSample] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const missingComplaintsFile = dataset && !dataset.complaints_csv_exists;
  if (!missingComplaintsFile && totalComplaints > 0) {
    return null;
  }

  async function handleLoadSample() {
    setLoadingSample(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.seedSampleDataset();
      setNotice(`Loaded ${res.import_result?.imported ?? res.generated_rows} municipal complaints into SQLite.`);
      onDataUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sample dataset.');
    } finally {
      setLoadingSample(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const text = await file.text();
      const res = await api.uploadDatasetCsv('complaints', text);
      setNotice(
        `Imported ${res.import_result?.imported ?? 0} complaints (${res.import_result?.skipped_duplicates ?? 0} duplicates skipped).`
      );
      onDataUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload complaints CSV.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-950/20 p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-amber-500/15 p-2 text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-amber-200">
              {missingComplaintsFile
                ? 'Dataset file missing: output/complaints.csv'
                : 'No complaints loaded in SQLite yet'}
            </h3>
            <p className="mt-1 max-w-2xl text-sm text-slate-300">
              {missingComplaintsFile
                ? 'The expected Module 1 file output/complaints.csv was not found on disk. Upload your complaints.csv file or load a 500-complaint municipal dataset to continue immediately.'
                : 'Import output/complaints.csv or load a 500-complaint sample dataset to populate the dashboard.'}
            </p>
            {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
            {notice && <p className="mt-2 text-xs text-emerald-400">{notice}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleFileSelect}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || loadingSample}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0F192D] px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4 text-blue-400" />
            {uploading ? 'Importing CSV...' : 'Upload complaints.csv'}
          </button>

          <button
            type="button"
            onClick={handleLoadSample}
            disabled={loadingSample || uploading}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Database className="h-4 w-4" />
            {loadingSample ? 'Loading 500 Records...' : 'Load 500 Sample Complaints'}
          </button>
        </div>
      </div>
    </div>
  );
}
