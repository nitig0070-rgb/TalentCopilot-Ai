import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Briefcase,
  CheckCircle2,
  Clock,
  CalendarCheck,
  TrendingUp,
  Search,
  ArrowUpRight,
  Activity,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import { apiClient } from '../api/client.js';
import { CardSkeleton, TableSkeleton } from '../components/Skeleton.jsx';
import { ErrorState, EmptyState } from '../components/EmptyState.jsx';
import { StatusBadge, ScorePill, DemoBadge } from '../components/StatusBadge.jsx';

export default function DashboardPage() {
  const [stats, setStats] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [jobFilter, setJobFilter] = useState('all');
  const [recordType, setRecordType] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, jobsRes] = await Promise.all([
        apiClient.getDashboardStats({ jobId: jobFilter, recordType }),
        apiClient.getJobs(),
      ]);
      setStats(statsRes);
      setJobs(jobsRes.jobs || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [jobFilter, recordType]);

  if (error) {
    return <ErrorState message={error} onRetry={loadData} />;
  }

  const metrics = stats?.metrics || {};
  const kpiCards = [
    { label: 'Total Candidates', value: metrics.totalCandidates ?? 0, icon: Users, accent: 'text-blue-600 bg-blue-50' },
    { label: 'Active Jobs', value: metrics.totalActiveJobs ?? 0, icon: Briefcase, accent: 'text-indigo-600 bg-indigo-50' },
    { label: 'Shortlisted', value: metrics.totalShortlisted ?? 0, icon: CheckCircle2, accent: 'text-emerald-600 bg-emerald-50' },
    { label: 'Under Review', value: metrics.underReview ?? 0, icon: Clock, accent: 'text-amber-600 bg-amber-50' },
    { label: 'Interviews', value: metrics.totalInterviews ?? 0, icon: CalendarCheck, accent: 'text-violet-600 bg-violet-50' },
    {
      label: 'Avg Match Score',
      value: `${metrics.averageMatchScore ?? 0}%`,
      icon: TrendingUp,
      accent: 'text-slate-900 bg-slate-100',
    },
  ];

  const q = searchQuery.toLowerCase().trim();
  const filteredTopCandidates = (stats?.topCandidates || []).filter(
    (c) =>
      !q ||
      (c.name || '').toLowerCase().includes(q) ||
      (c.job_title || '').toLowerCase().includes(q) ||
      (c.skills || []).some((s) => s.toLowerCase().includes(q))
  );

  const filteredJobStats = (stats?.jobStats || []).filter(
    (j) => !q || (j.title || '').toLowerCase().includes(q) || (j.location || '').toLowerCase().includes(q)
  );

  return (
    <div className="space-y-6">
      {/* Header + Filters */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Recruitment Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live pipeline telemetry, AI match analytics, and recent candidate activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter dashboard..."
              className="pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 w-48"
            />
          </div>
          <select
            value={jobFilter}
            onChange={(e) => setJobFilter(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <option value="all">All Jobs</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
          <select
            value={recordType}
            onChange={(e) => setRecordType(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <option value="all">All Records (Real + Demo)</option>
            <option value="real">Real Records Only</option>
            <option value="demo">Demo Seed Only</option>
          </select>
        </div>
      </div>

      {/* KPI Cards */}
      {loading ? (
        <CardSkeleton count={6} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs hover:border-slate-300 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">{card.label}</span>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${card.accent}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-semibold text-slate-900 mt-3 tabular-nums">{card.value}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Candidate Pipeline Distribution</h2>
              <p className="text-xs text-slate-500">Current stage counts across active applications</p>
            </div>
            <Link to="/candidates" className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1">
              Manage Pipeline <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats?.pipeline || []} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="stage" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                />
                <Bar dataKey="count" name="Candidates" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Application Intake Trend</h2>
            <p className="text-xs text-slate-500">Daily applications recorded in SQLite</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats?.dailyActivity || []} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <defs>
                  <linearGradient id="areaBlue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }} />
                <Area type="monotone" dataKey="applications" stroke="#2563eb" strokeWidth={2} fill="url(#areaBlue)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Candidates & Job-wise Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Top Matching Candidates</h2>
              <p className="text-xs text-slate-500">Ranked by explainable role alignment score</p>
            </div>
            <Link to="/upload" className="text-xs font-medium text-blue-600 hover:text-blue-700">
              + Upload Resumes
            </Link>
          </div>
          {loading ? (
            <TableSkeleton rows={4} />
          ) : filteredTopCandidates.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No screened candidates match your filters"
                description="Upload resumes and run AI screening to see ranked candidate insights."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTopCandidates.map((c) => (
                <Link
                  key={`${c.id}-${c.application_id}`}
                  to={`/candidates/${c.id}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 truncate">{c.name || 'Unnamed Candidate'}</span>
                      <DemoBadge isDemo={c.is_demo} />
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {c.job_title} • {c.total_experience_years ?? '?'} yrs exp
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ScorePill score={c.match_score} />
                    <StatusBadge status={c.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Job-wise Candidate Statistics</h2>
              <p className="text-xs text-slate-500">Applicant volume, shortlists, and average match</p>
            </div>
            <Link to="/jobs" className="text-xs font-medium text-blue-600 hover:text-blue-700">
              Manage Jobs
            </Link>
          </div>
          {filteredJobStats.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No jobs found" description="Create a job description to begin screening candidates." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-3 py-2.5 text-center">Applicants</th>
                    <th className="px-3 py-2.5 text-center">Shortlisted</th>
                    <th className="px-3 py-2.5 text-right">Avg Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredJobStats.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">{j.title}</span>
                          <DemoBadge isDemo={Boolean(j.is_demo)} />
                        </div>
                        <div className="text-xs text-slate-500">{j.location}</div>
                      </td>
                      <td className="px-3 py-3 text-center font-medium text-slate-700 tabular-nums">{j.total_applicants}</td>
                      <td className="px-3 py-3 text-center font-medium text-emerald-700 tabular-nums">{j.shortlisted || 0}</td>
                      <td className="px-3 py-3 text-right">
                        {j.avg_score !== null ? <ScorePill score={j.avg_score} /> : <span className="text-xs text-slate-400">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Recent Jobs & Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent Job Openings</h2>
            <Link to="/jobs" className="text-xs font-medium text-blue-600 hover:underline">View all</Link>
          </div>
          <div className="space-y-3">
            {(stats?.recentJobs || []).map((job) => (
              <div key={job.id} className="p-3 rounded-lg border border-slate-100 bg-slate-50/50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-900 truncate">{job.title}</span>
                    <DemoBadge isDemo={job.is_demo} />
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {job.location} • {job.applicant_count} applicant(s)
                  </div>
                </div>
                <StatusBadge status={job.status} />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">Recent Audit & Screening Activity</h2>
          </div>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {(stats?.recentActivity || []).map((act) => (
              <div key={act.id} className="flex items-start justify-between gap-3 text-xs py-2 border-b border-slate-100 last:border-0">
                <div>
                  <span className="font-medium text-slate-800">{act.actor}</span>{' '}
                  <span className="text-slate-600">performed</span>{' '}
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{act.action}</span>
                  {act.entity_id && <span className="text-slate-500"> ({act.entity_type} #{act.entity_id})</span>}
                </div>
                <span className="text-slate-400 shrink-0">{new Date(act.created_at + 'Z').toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
