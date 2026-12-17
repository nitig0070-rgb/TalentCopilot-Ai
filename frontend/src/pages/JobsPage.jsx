import { useEffect, useState } from 'react';
import {
  Plus,
  Sparkles,
  Trash2,
  Edit3,
  Play,
  MapPin,
  Clock,
  Sliders,
  Check,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge, DemoBadge } from '../components/StatusBadge.jsx';
import { EmptyState, ErrorState } from '../components/EmptyState.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';

const EMPTY_FORM = {
  title: '',
  description: '',
  required_skills: '',
  preferred_skills: '',
  min_experience: 2,
  max_experience: '',
  education_requirements: '',
  location: 'Remote',
  employment_type: 'Full-time',
  responsibilities: '',
  evaluation_criteria: '',
  status: 'Active',
  scoring_weights: {
    requiredSkills: 40,
    relevantExperience: 25,
    projectRelevance: 20,
    preferredSkills: 10,
    education: 5,
  },
};

function splitCsv(str) {
  return String(str || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(str) {
  return String(str || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function JobsPage() {
  const { addToast } = useToast();
  const [jobs, setJobs] = useState([]);
  const [selectedJob, setSelectedJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [analyzingId, setAnalyzingId] = useState(null);
  const [screeningId, setScreeningId] = useState(null);

  const loadJobs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getJobs();
      setJobs(res.jobs || []);
      if (selectedJob) {
        const refreshed = (res.jobs || []).find((j) => j.id === selectedJob.id);
        setSelectedJob(refreshed || res.jobs?.[0] || null);
      } else if (res.jobs?.length > 0) {
        setSelectedJob(res.jobs[0]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
  }, []);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEditModal = (job) => {
    setEditingId(job.id);
    setForm({
      title: job.title,
      description: job.description,
      required_skills: (job.required_skills || []).join(', '),
      preferred_skills: (job.preferred_skills || []).join(', '),
      min_experience: job.min_experience ?? 0,
      max_experience: job.max_experience ?? '',
      education_requirements: job.education_requirements || '',
      location: job.location || 'Remote',
      employment_type: job.employment_type || 'Full-time',
      responsibilities: (job.responsibilities || []).join('\n'),
      evaluation_criteria: (job.evaluation_criteria || []).join('\n'),
      status: job.status || 'Active',
      scoring_weights: job.scoring_weights || EMPTY_FORM.scoring_weights,
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const weightSum = Object.values(form.scoring_weights).reduce((a, b) => a + Number(b || 0), 0);
    if (weightSum !== 100) {
      addToast(`Scoring weights must sum to 100% (currently ${weightSum}%).`, 'warning');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        description: form.description,
        required_skills: splitCsv(form.required_skills),
        preferred_skills: splitCsv(form.preferred_skills),
        min_experience: Number(form.min_experience || 0),
        max_experience: form.max_experience === '' ? null : Number(form.max_experience),
        education_requirements: form.education_requirements,
        location: form.location,
        employment_type: form.employment_type,
        responsibilities: splitLines(form.responsibilities),
        evaluation_criteria: splitLines(form.evaluation_criteria),
        scoring_weights: form.scoring_weights,
        status: form.status,
      };
      if (editingId) {
        const res = await apiClient.updateJob(editingId, payload);
        addToast('Job description updated.', 'success');
        setSelectedJob(res.job);
      } else {
        const res = await apiClient.createJob(payload);
        addToast('Job description created.', 'success');
        setSelectedJob(res.job);
      }
      setShowModal(false);
      await loadJobs();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (job) => {
    if (!window.confirm(`Delete "${job.title}" and all linked applications?`)) return;
    try {
      await apiClient.deleteJob(job.id);
      addToast('Job deleted.', 'success');
      if (selectedJob?.id === job.id) setSelectedJob(null);
      await loadJobs();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleAnalyzeJd = async (job) => {
    setAnalyzingId(job.id);
    try {
      const res = await apiClient.analyzeJob(job.id);
      setSelectedJob(res.job);
      addToast(
        res.aiMeta?.isMockAi
          ? 'JD analyzed using Demo Fallback AI.'
          : `JD analyzed by ${res.aiMeta?.provider || 'AI'} (${res.aiMeta?.modelUsed}) and requirements extracted.`,
        res.aiMeta?.isMockAi ? 'info' : 'success'
      );
      await loadJobs();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleBulkScreen = async (job) => {
    setScreeningId(job.id);
    try {
      const res = await apiClient.runJobScreening(job.id);
      addToast(`Screened ${res.screenedCount} candidate(s) for ${job.title}.`, 'success');
      await loadJobs();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setScreeningId(null);
    }
  };

  if (error) return <ErrorState message={error} onRetry={loadJobs} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Job Descriptions</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Create roles, extract structured requirements with the JD Analyzer Agent, and configure scoring weights.
          </p>
        </div>
        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors shadow-xs"
        >
          <Plus className="w-4 h-4" />
          New Job Description
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No job descriptions yet"
          description="Create your first job opening so you can analyze requirements and screen resumes."
          action={
            <button onClick={openCreateModal} className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg">
              Create Job
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Job List */}
          <div className="lg:col-span-5 space-y-3">
            {jobs.map((job) => {
              const active = selectedJob?.id === job.id;
              return (
                <div
                  key={job.id}
                  onClick={() => setSelectedJob(job)}
                  className={`cursor-pointer rounded-xl border p-4 transition-all ${
                    active
                      ? 'bg-white border-blue-500 ring-2 ring-blue-500/10 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{job.title}</h3>
                        <DemoBadge isDemo={job.is_demo} />
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {job.location}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> {job.min_experience}+ yrs
                        </span>
                      </div>
                    </div>
                    <StatusBadge status={job.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(job.required_skills || []).slice(0, 4).map((s) => (
                      <span key={s} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                        {s}
                      </span>
                    ))}
                    {(job.required_skills || []).length > 4 && (
                      <span className="text-[11px] text-slate-400">+{job.required_skills.length - 4}</span>
                    )}
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>{job.applicant_count ?? 0} applicants</span>
                    <span>Avg score: {job.avg_score ? `${job.avg_score}%` : '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Job Detail */}
          <div className="lg:col-span-7">
            {selectedJob && (
              <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-semibold text-slate-900">{selectedJob.title}</h2>
                      <StatusBadge status={selectedJob.status} />
                      <DemoBadge isDemo={selectedJob.is_demo} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {selectedJob.location} • {selectedJob.employment_type} • {selectedJob.min_experience}
                      {selectedJob.max_experience ? `-${selectedJob.max_experience}` : '+'} years experience
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleAnalyzeJd(selectedJob)}
                      disabled={analyzingId === selectedJob.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {analyzingId === selectedJob.id ? 'Analyzing...' : 'Analyze JD'}
                    </button>
                    <button
                      onClick={() => handleBulkScreen(selectedJob)}
                      disabled={screeningId === selectedJob.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {screeningId === selectedJob.id ? 'Screening...' : 'Run Bulk Screening'}
                    </button>
                    <button
                      onClick={() => openEditModal(selectedJob)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                      title="Edit JD & Extracted Requirements"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(selectedJob)}
                      className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                      title="Delete JD"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Description</h3>
                  <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">{selectedJob.description}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                    <h4 className="text-xs font-semibold text-slate-700 mb-2">Mandatory Skills</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedJob.required_skills || []).length > 0 ? (
                        selectedJob.required_skills.map((s) => (
                          <span key={s} className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-xs font-medium">
                            {s}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">Run "Analyze JD" or edit to add mandatory skills.</span>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                    <h4 className="text-xs font-semibold text-slate-700 mb-2">Preferred Skills</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedJob.preferred_skills || []).length > 0 ? (
                        selectedJob.preferred_skills.map((s) => (
                          <span key={s} className="px-2.5 py-1 rounded-md bg-white text-slate-700 border border-slate-200 text-xs font-medium">
                            {s}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">None specified</span>
                      )}
                    </div>
                  </div>
                </div>

                {selectedJob.education_requirements && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">Education Requirements</h3>
                    <p className="text-sm text-slate-700">{selectedJob.education_requirements}</p>
                  </div>
                )}

                {(selectedJob.responsibilities || []).length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Key Responsibilities</h3>
                    <ul className="list-disc list-inside space-y-1 text-sm text-slate-700">
                      {selectedJob.responsibilities.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(selectedJob.evaluation_criteria || []).length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">AI Evaluation Criteria</h3>
                    <ul className="space-y-1 text-sm text-slate-700">
                      {selectedJob.evaluation_criteria.map((c, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Sliders className="w-3.5 h-3.5 text-blue-600" />
                      Configurable Role Scoring Weights
                    </div>
                    <button onClick={() => openEditModal(selectedJob)} className="text-xs text-blue-600 hover:underline">
                      Adjust Weights
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                    {Object.entries(selectedJob.scoring_weights || {}).map(([k, v]) => (
                      <div key={k} className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] text-slate-500 capitalize">{k.replace(/([A-Z])/g, ' $1')}</div>
                        <div className="text-sm font-semibold text-slate-900 mt-0.5">{v}%</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="text-base font-semibold text-slate-900">
                {editingId ? 'Edit Job Description & Requirements' : 'Create Job Description'}
              </h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Job Title *</label>
                  <input
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="e.g. Senior Full-Stack Engineer"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
                  <input
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Min Experience (yrs)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.min_experience}
                    onChange={(e) => setForm({ ...form, min_experience: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Experience (yrs)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.max_experience}
                    onChange={(e) => setForm({ ...form, max_experience: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Paused">Paused</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Job Description *</label>
                <textarea
                  required
                  rows={4}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Paste the complete job description..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Required Skills (comma-separated)</label>
                  <input
                    value={form.required_skills}
                    onChange={(e) => setForm({ ...form, required_skills: e.target.value })}
                    placeholder="React, Node.js, PostgreSQL"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Preferred Skills (comma-separated)</label>
                  <input
                    value={form.preferred_skills}
                    onChange={(e) => setForm({ ...form, preferred_skills: e.target.value })}
                    placeholder="Docker, Redis, CI/CD"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Education Requirements</label>
                <input
                  value={form.education_requirements}
                  onChange={(e) => setForm({ ...form, education_requirements: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Responsibilities (one per line)</label>
                <textarea
                  rows={3}
                  value={form.responsibilities}
                  onChange={(e) => setForm({ ...form, responsibilities: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">Scoring Weights (must sum to 100%)</label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {Object.entries(form.scoring_weights).map(([k, val]) => (
                    <div key={k}>
                      <span className="block text-[11px] text-slate-500 capitalize mb-1">{k.replace(/([A-Z])/g, ' $1')}</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={val}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            scoring_weights: { ...form.scoring_weights, [k]: Number(e.target.value) },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded border border-slate-200 text-center"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
