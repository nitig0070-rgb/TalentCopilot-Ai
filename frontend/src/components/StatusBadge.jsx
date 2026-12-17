export const PIPELINE_STATUSES = [
  'Applied',
  'Screening',
  'Shortlisted',
  'Interview',
  'Selected',
  'Rejected',
  'Withdrawn',
];

const STATUS_STYLES = {
  Applied: 'bg-slate-100 text-slate-700 border-slate-200',
  Screening: 'bg-blue-50 text-blue-700 border-blue-200',
  Shortlisted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Interview: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Selected: 'bg-teal-50 text-teal-800 border-teal-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Withdrawn: 'bg-amber-50 text-amber-700 border-amber-200',
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Paused: 'bg-amber-50 text-amber-700 border-amber-200',
  Closed: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function StatusBadge({ status }) {
  const cls = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}`}>
      {status}
    </span>
  );
}

export function ScorePill({ score }) {
  if (score === null || score === undefined) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-500 border border-slate-200">
        Unscreened
      </span>
    );
  }
  const num = Number(score);
  let cls = 'bg-rose-50 text-rose-700 border-rose-200';
  if (num >= 80) cls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  else if (num >= 65) cls = 'bg-blue-50 text-blue-700 border-blue-200';
  else if (num >= 50) cls = 'bg-amber-50 text-amber-700 border-amber-200';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border tabular-nums ${cls}`}>
      {num}% match
    </span>
  );
}

export function DemoBadge({ isDemo }) {
  if (!isDemo) return null;
  return (
    <span
      title="Sample seeded demonstration record"
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-slate-100 text-slate-500 border border-slate-200"
    >
      Demo
    </span>
  );
}
