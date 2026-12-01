import React from 'react';

interface StatusTagProps {
  value: string;
}

export function StatusTag({ value }: StatusTagProps) {
  const norm = (value || '').toLowerCase();
  let classes = 'border-slate-700 bg-slate-800/70 text-slate-300';

  if (
    norm === 'resolved' ||
    norm === 'completed' ||
    norm === 'approved' ||
    norm === 'low' ||
    norm === 'low risk' ||
    norm.startsWith('verified')
  ) {
    classes = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  } else if (norm === 'in progress' || norm === 'assigned' || norm === 'proposed') {
    classes = 'border-blue-500/30 bg-blue-500/10 text-blue-300';
  } else if (
    norm === 'pending' ||
    norm === 'open' ||
    norm === 'medium' ||
    norm === 'medium risk' ||
    norm.includes('hypothesis')
  ) {
    classes = 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  } else if (
    norm === 'escalated' ||
    norm === 'critical' ||
    norm === 'rejected' ||
    norm === 'high' ||
    norm === 'high risk' ||
    norm.includes('disputed')
  ) {
    classes = 'border-rose-500/30 bg-rose-500/10 text-rose-300';
  }

  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${classes}`}>
      {value}
    </span>
  );
}
