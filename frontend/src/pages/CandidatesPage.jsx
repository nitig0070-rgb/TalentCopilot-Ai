import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  Download,
  GitCompare,
  ArrowUpDown,
  Eye,
  X,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { apiClient } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { PIPELINE_STATUSES, StatusBadge, ScorePill, DemoBadge } from '../components/StatusBadge.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../components/EmptyState.jsx';

export default function CandidatesPage() {
  const { addToast } = useToast();
  const [candidates, setCandidates] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [jobId, setJobId] = useState('all');
  const [status, setStatus] = useState('All');
  const [minScore, setMinScore] = useState('');
  const [sortBy, setSortBy] = useState('score_desc');
  const [recordType, setRecordType] = useState('all');

  const [selectedIds, setSelectedIds] = useState([]);
  const [comparisonData, setComparisonData] = useState(null);
  const [comparing, setComparing] = useState(false);

  const loadCandidates = async () => {
    setLoading(true);
    setError(null);
    try {
      const [candRes, jobRes] = await Promise.all([
        apiClient.getCandidates({
          search: search || undefined,
          jobId,
          status,
          minScore: minScore || undefined,
          sortBy,
          recordType,
        }),
        apiClient.getJobs(),
      ]);
      setCandidates(candRes.candidates || []);
      setJobs(jobRes.jobs || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadCandidates, 200);
    return () => clearTimeout(timer);
  }, [search, jobId, status, minScore, sortBy, recordType]);

  const handleStatusChange = async (candidate, newStatus) => {
    try {
      await apiClient.updateCandidateStatus(candidate.id, {
        status: newStatus,
        applicationId: candidate.application_id,
      });
      addToast(`${candidate.name || 'Candidate'} moved to ${newStatus}.`, 'success');
      loadCandidates();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev
    );
  };

  const handleCompare = async () => {
    if (selectedIds.length < 2) {
      addToast('Select 2 or 3 candidates to compare side by side.', 'warning');
      return;
    }
    setComparing(true);
    try {
      const res = await apiClient.compareCandidates(selectedIds);
      setComparisonData(res.comparison || []);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setComparing(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={loadCandidates} />;

  const handleExportCsv = async () => {
    try {
      await apiClient.downloadCsvReport({
        search: search || undefined,
        jobId,
        status,
        minScore: minScore || undefined,
        sortBy,
        recordType,
      });
      addToast('Candidate report exported as CSV.', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Candidates</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Review AI-screened profiles, compare candidates for the same role, and manage human pipeline decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedIds.length >= 2 && (
            <button
              onClick={handleCompare}
              disabled={comparing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
            >
              <GitCompare className="w-4 h-4" />
              Compare ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, skill, job..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <select
          value={jobId}
          onChange={(e) => setJobId(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
        >
          <option value="all">All Jobs</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>{j.title}</option>
          ))}
        </select>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
        >
          <option value="All">All Statuses</option>
          {PIPELINE_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          value={minScore}
          onChange={(e) => setMinScore(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
        >
          <option value="">Any Match Score</option>
          <option value="80">80%+ (Strong)</option>
          <option value="65">65%+ (Good)</option>
          <option value="50">50%+ (Fair)</option>
        </select>

        <div className="flex gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="flex-1 px-2.5 py-2 text-sm rounded-lg border border-slate-200 bg-white"
          >
            <option value="score_desc">Score: High → Low</option>
            <option value="score_asc">Score: Low → High</option>
            <option value="date_desc">Newest First</option>
            <option value="name_asc">Name A–Z</option>
          </select>
          <select
            value={recordType}
            onChange={(e) => setRecordType(e.target.value)}
            className="px-2 py-2 text-sm rounded-lg border border-slate-200 bg-white"
            title="Filter real vs demo records"
          >
            <option value="all">All</option>
            <option value="real">Real</option>
            <option value="demo">Demo</option>
          </select>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={6} />
      ) : candidates.length === 0 ? (
        <EmptyState
          title="No candidates match your filters"
          description="Try clearing filters or upload PDF resumes to populate your candidate pipeline."
          action={
            <Link to="/upload" className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg">
              Upload Resumes
            </Link>
          }
        />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                  </th>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Experience</th>
                  <th className="px-4 py-3">Top Skills</th>
                  <th className="px-4 py-3">AI Match</th>
                  <th className="px-4 py-3">Pipeline Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <tr key={`${c.id}-${c.application_id || 'none'}`} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(c.id)}
                          aria-label={`Select ${c.name || 'candidate'} for comparison`}
                          className="rounded border-slate-300 text-blue-600"
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <Link to={`/candidates/${c.id}`} className="font-semibold text-slate-900 hover:text-blue-600">
                            {c.name || c.original_filename || 'Unnamed Candidate'}
                          </Link>
                          <DemoBadge isDemo={c.is_demo} />
                        </div>
                        <div className="text-xs text-slate-500">{c.email || 'Email unknown'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        <div className="font-medium">{c.job_title || 'Unassigned'}</div>
                        <div className="text-xs text-slate-400">{new Date(c.applied_at).toLocaleDateString()}</div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 tabular-nums">
                        {c.total_experience_years !== null && c.total_experience_years !== undefined
                          ? `${c.total_experience_years} yrs`
                          : <span className="text-slate-400 text-xs">Unknown</span>}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {(c.skills || []).slice(0, 3).map((s) => (
                            <span key={s} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                              {s}
                            </span>
                          ))}
                          {(c.skills || []).length > 3 && (
                            <span className="text-[11px] text-slate-400">+{c.skills.length - 3}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <ScorePill score={c.match_score} />
                      </td>
                      <td className="px-4 py-3.5">
                        {c.application_id ? (
                          <select
                            value={c.application_status}
                            onChange={(e) => handleStatusChange(c, e.target.value)}
                            className="text-xs font-medium rounded-lg border border-slate-200 px-2.5 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                          >
                            {PIPELINE_STATUSES.map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                        ) : (
                          <StatusBadge status="Applied" />
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Link
                          to={`/candidates/${c.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="w-3.5 h-3.5" /> Profile
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Comparison Modal */}
      {comparisonData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-5xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Side-by-Side Candidate Comparison</h2>
                <p className="text-xs text-slate-500">Compare explainable AI scores, skill coverage, and experience evidence</p>
              </div>
              <button onClick={() => setComparisonData(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              {comparisonData.map((item) => (
                <div key={item.id} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/40">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">{item.name || 'Unnamed'}</h3>
                      <p className="text-xs text-slate-500">{item.job_title || 'Unassigned'}</p>
                    </div>
                    <ScorePill score={item.match_score} />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Experience</span>
                    <span className="font-medium text-slate-800">{item.total_experience_years ?? 'Unknown'} yrs</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Status</span>
                    <StatusBadge status={item.application_status || 'Applied'} />
                  </div>
                  {item.screening && (
                    <>
                      <div>
                        <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1 mb-1">
                          <Check className="w-3.5 h-3.5" /> Matching Skills ({item.screening.matching_skills.length})
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {item.screening.matching_skills.map((s) => (
                            <span key={s} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px]">{s}</span>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-amber-700 flex items-center gap-1 mb-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> Missing Mandatory ({item.screening.missing_mandatory_skills.length})
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {item.screening.missing_mandatory_skills.length > 0 ? (
                            item.screening.missing_mandatory_skills.map((s) => (
                              <span key={s} className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[11px]">{s}</span>
                            ))
                          ) : (
                            <span className="text-[11px] text-slate-500">None</span>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-200">
                        {item.screening.ai_summary}
                      </p>
                    </>
                  )}
                  <Link
                    to={`/candidates/${item.id}`}
                    className="block text-center py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-blue-600 hover:bg-slate-50"
                  >
                    Open Full Profile
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
