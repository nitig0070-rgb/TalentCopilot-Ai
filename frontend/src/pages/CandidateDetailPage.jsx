import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Mail,
  Phone,
  Briefcase,
  GraduationCap,
  FolderGit2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  MessageSquarePlus,
  Calendar,
  Copy,
  Download,
  FileText,
  Send,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { apiClient } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { PIPELINE_STATUSES, StatusBadge, ScorePill, DemoBadge } from '../components/StatusBadge.jsx';
import { ErrorState } from '../components/EmptyState.jsx';
import { TableSkeleton } from '../components/Skeleton.jsx';

const QUESTION_CATEGORIES = ['Technical', 'Project-based', 'Conceptual', 'HR', 'Scenario-based'];
const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced'];

export default function CandidateDetailPage() {
  const { id } = useParams();
  const { addToast } = useToast();

  const [data, setData] = useState(null);
  const [selectedAppIndex, setSelectedAppIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [screeningLoading, setScreeningLoading] = useState(false);

  // Interview Questions state
  const [qDifficulty, setQDifficulty] = useState('Intermediate');
  const [qCategoryFilter, setQCategoryFilter] = useState('All');
  const [qDiffFilter, setQDiffFilter] = useState('All');
  const [generatingQ, setGeneratingQ] = useState(false);

  // Interview Coordination state
  const [interviewerName, setInterviewerName] = useState('Alex Rivera (Engineering Manager)');
  const [interviewerEmail, setInterviewerEmail] = useState('alex.rivera@company.local');
  const [suggestedSlots, setSuggestedSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [creatingDraft, setCreatingDraft] = useState(false);
  const [confirmingScheduleId, setConfirmingScheduleId] = useState(null);
  const [showResumeModal, setShowResumeModal] = useState(false);
  const [resumeBlobUrl, setResumeBlobUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  const openResumePreview = async (cand) => {
    setShowResumeModal(true);
    if (!cand?.resume_path) return;
    setLoadingPreview(true);
    try {
      const url = await apiClient.fetchResumeBlobUrl(cand.id);
      setResumeBlobUrl(url);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const closeResumePreview = () => {
    setShowResumeModal(false);
    if (resumeBlobUrl) {
      URL.revokeObjectURL(resumeBlobUrl);
      setResumeBlobUrl('');
    }
  };

  const loadDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getCandidate(id);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [id]);

  if (loading) return <TableSkeleton rows={6} />;
  if (error) return <ErrorState message={error} onRetry={loadDetail} />;
  if (!data?.candidate) return <ErrorState message="Candidate not found." />;

  const { candidate, applications = [], timeline = [] } = data;
  const activeApp = applications[selectedAppIndex] || null;
  const screening = activeApp?.screening || null;

  const handleStatusUpdate = async (newStatus) => {
    if (!activeApp) return;
    try {
      await apiClient.updateCandidateStatus(candidate.id, {
        status: newStatus,
        applicationId: activeApp.id,
      });
      addToast(`Candidate status updated to ${newStatus}.`, 'success');
      await loadDetail();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleRunScreening = async () => {
    if (!activeApp) return;
    setScreeningLoading(true);
    try {
      const res = await apiClient.runApplicationScreening(activeApp.id);
      addToast(
        res.aiMeta?.isMockAi
          ? 'Screened with Demo Fallback AI.'
          : `Candidate screened successfully with ${res.aiMeta?.provider || 'AI'} (${res.aiMeta?.modelUsed}).`,
        'success'
      );
      await loadDetail();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setScreeningLoading(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!activeApp || !noteText.trim()) return;
    setSavingNote(true);
    try {
      await apiClient.addCandidateNote(candidate.id, {
        applicationId: activeApp.id,
        note: noteText.trim(),
      });
      setNoteText('');
      addToast('Recruiter note added.', 'success');
      await loadDetail();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleGenerateQuestions = async () => {
    if (!activeApp) return;
    setGeneratingQ(true);
    try {
      const res = await apiClient.generateInterviewQuestions(activeApp.id, {
        difficulty: qDifficulty,
        categories: qCategoryFilter !== 'All' ? [qCategoryFilter] : [],
        count: 6,
      });
      addToast(`Generated ${res.questions?.length || 0} tailored interview questions.`, 'success');
      await loadDetail();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setGeneratingQ(false);
    }
  };

  const filteredQuestions = (activeApp?.questions || []).filter((q) => {
    if (qCategoryFilter !== 'All' && q.category !== qCategoryFilter) return false;
    if (qDiffFilter !== 'All' && q.difficulty !== qDiffFilter) return false;
    return true;
  });

  const copyQuestionsMarkdown = () => {
    const md = filteredQuestions
      .map(
        (q, i) =>
          `### ${i + 1}. [${q.category} • ${q.difficulty}] ${q.question}\n- **Skill Assessed:** ${q.skill_assessed}\n- **Evaluation Points:**\n${(q.evaluation_points || []).map((p) => `  - ${p}`).join('\n')}`
      )
      .join('\n\n');
    navigator.clipboard.writeText(md);
    addToast('Interview questions copied to clipboard as Markdown.', 'success');
  };

  const downloadQuestionsFile = () => {
    const content = [
      `# Interview Guide: ${candidate.name || 'Candidate'} — ${activeApp?.job_title || 'Role'}`,
      `Generated on ${new Date().toLocaleDateString()}`,
      '',
      ...filteredQuestions.map(
        (q, i) =>
          `## ${i + 1}. ${q.question}\n- Category: ${q.category}\n- Difficulty: ${q.difficulty}\n- Skill Assessed: ${q.skill_assessed}\n- Evaluation Points:\n${(q.evaluation_points || []).map((p) => `  - ${p}`).join('\n')}\n`
      ),
    ].join('\n');
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(candidate.name || 'candidate').toLowerCase().replace(/\s+/g, '_')}_interview_questions.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadSlots = async () => {
    if (!activeApp) return;
    try {
      const res = await apiClient.getSuggestedSlots(activeApp.id);
      setSuggestedSlots(res.slots || []);
      if (res.slots?.[0]) setSelectedSlot(res.slots[0].slot);
      addToast(res.note, 'info');
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleCreateScheduleDraft = async (e) => {
    e.preventDefault();
    if (!activeApp || !selectedSlot) return;
    setCreatingDraft(true);
    try {
      await apiClient.createInterviewDraft(activeApp.id, {
        interviewerName,
        interviewerEmail,
        scheduledSlot: selectedSlot,
        durationMinutes: 45,
      });
      addToast('Interview draft created. Review & approve below before dispatching.', 'success');
      await loadDetail();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setCreatingDraft(false);
    }
  };

  const handleConfirmSchedule = async (scheduleId) => {
    setConfirmingScheduleId(scheduleId);
    try {
      const res = await apiClient.confirmInterviewSchedule(scheduleId);
      addToast(res.dispatch?.notice || 'Interview confirmed!', res.dispatch?.simulated ? 'warning' : 'success');
      await loadDetail();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setConfirmingScheduleId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <Link to="/candidates" className="mt-1 p-2 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {candidate.name || candidate.original_filename || 'Unnamed Candidate'}
              </h1>
              <DemoBadge isDemo={candidate.is_demo} />
              {activeApp && <StatusBadge status={activeApp.status} />}
              {activeApp && <ScorePill score={activeApp.match_score} />}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-1">
              <span className="inline-flex items-center gap-1">
                <Mail className="w-3.5 h-3.5" /> {candidate.email || 'Email not provided'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5" /> {candidate.phone || 'Phone not provided'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Briefcase className="w-3.5 h-3.5" /> {candidate.total_experience_years ?? 'Unknown'} yrs experience
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openResumePreview(candidate)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50"
          >
            <FileText className="w-4 h-4" /> Resume Preview
          </button>
          {activeApp && (
            <>
              <button
                onClick={handleRunScreening}
                disabled={screeningLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${screeningLoading ? 'animate-spin' : ''}`} />
                {screening ? 'Re-Screen AI' : 'Run AI Screening'}
              </button>
              <button
                onClick={() => handleStatusUpdate('Shortlisted')}
                className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Shortlist
              </button>
              <button
                onClick={() => handleStatusUpdate('Interview')}
                className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
              >
                Move to Interview
              </button>
              <select
                value={activeApp.status}
                onChange={(e) => handleStatusUpdate(e.target.value)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
              >
                {PIPELINE_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {/* Multi-application selector if candidate applied to >1 job */}
      {applications.length > 1 && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Viewing application for:</span>
          {applications.map((a, idx) => (
            <button
              key={a.id}
              onClick={() => setSelectedAppIndex(idx)}
              className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                idx === selectedAppIndex ? 'bg-blue-50 border-blue-300 text-blue-700' : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              {a.job_title}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: AI Evaluation + Profile */}
        <div className="lg:col-span-7 space-y-6">
          {/* Explainable Screening Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-slate-900">Explainable AI Screening Analysis</h2>
              </div>
              {activeApp && <span className="text-xs text-slate-500">Role: {activeApp.job_title}</span>}
            </div>

            {screening ? (
              <>
                <p className="text-sm text-slate-700 bg-slate-50 rounded-lg p-3.5 border border-slate-100 leading-relaxed">
                  {screening.ai_summary}
                </p>

                {screening.unknown_fields?.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                    <HelpCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Unknown Resume Information:</span>{' '}
                      {screening.unknown_fields.join(', ')}. Missing fields are flagged transparently and never auto-rejected.
                    </div>
                  </div>
                )}

                {/* Score Breakdown */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-700">Weighted Score Breakdown</div>
                  {Object.entries(screening.evaluation_breakdown || {}).map(([key, dim]) => (
                    <div key={key} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-700 capitalize">
                          {key.replace(/([A-Z])/g, ' $1')} ({dim.weight}% weight)
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">{dim.score}/100</span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-600 rounded-full" style={{ width: `${dim.score}%` }} />
                      </div>
                      <p className="text-[11px] text-slate-500">{dim.note}</p>
                    </div>
                  ))}
                </div>

                {/* Matching vs Missing Skills */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1 mb-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Matching Skills
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(screening.matching_skills || []).map((s) => (
                        <span key={s} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs">
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-rose-700 flex items-center gap-1 mb-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> Missing Mandatory Skills
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(screening.missing_mandatory_skills || []).length > 0 ? (
                        screening.missing_mandatory_skills.map((s) => (
                          <span key={s} className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-xs">
                            {s}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-500">All mandatory skills matched</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Supporting Evidence */}
                {(screening.supporting_evidence || []).length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-700 mb-1.5">Supporting Resume Evidence</div>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc list-inside">
                      {screening.supporting_evidence.map((ev, i) => (
                        <li key={i}>{ev}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                  <span>Advisory evaluation only. Human recruiters retain final hiring and rejection authority.</span>
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-500 py-4">
                This application has not been screened yet. Click "Run AI Screening" above to evaluate against the Job Description.
              </div>
            )}
          </div>

          {/* Profile Details: Skills, Experience, Projects, Education */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
            <h2 className="text-sm font-semibold text-slate-900">Extracted Candidate Profile</h2>

            <div>
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Skills</h3>
              <div className="flex flex-wrap gap-1.5">
                {(candidate.skills || []).length > 0 ? (
                  candidate.skills.map((s) => (
                    <span key={s} className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-medium">
                      {s}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-400">No skills extracted</span>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5" /> Work Experience
              </h3>
              <div className="space-y-3">
                {(candidate.experience || []).length > 0 ? (
                  candidate.experience.map((exp, i) => (
                    <div key={i} className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <div className="flex justify-between text-sm font-semibold text-slate-900">
                        <span>{exp.role || 'Role'}</span>
                        <span className="text-xs font-normal text-slate-500">{exp.duration || ''}</span>
                      </div>
                      {exp.company && <div className="text-xs text-blue-600 font-medium">{exp.company}</div>}
                      {(exp.highlights || []).length > 0 && (
                        <ul className="mt-1.5 space-y-1 text-xs text-slate-600 list-disc list-inside">
                          {exp.highlights.map((h, j) => (
                            <li key={j}>{h}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">No work experience extracted.</p>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <FolderGit2 className="w-3.5 h-3.5" /> Projects
              </h3>
              <div className="space-y-2.5">
                {(candidate.projects || []).length > 0 ? (
                  candidate.projects.map((p, i) => (
                    <div key={i} className="p-3 rounded-lg border border-slate-100 bg-slate-50/60">
                      <div className="text-sm font-medium text-slate-900">{p.name}</div>
                      {p.description && <p className="text-xs text-slate-600 mt-0.5">{p.description}</p>}
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">No projects extracted.</p>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5" /> Education
              </h3>
              {(candidate.education || []).length > 0 ? (
                <div className="space-y-1.5 text-sm text-slate-700">
                  {candidate.education.map((edu, i) => (
                    <div key={i}>
                      <span className="font-medium">{edu.degree || 'Degree'}</span>
                      {edu.institution ? ` — ${edu.institution}` : ''}
                      {edu.year ? ` (${edu.year})` : ''}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">Education details not provided.</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Interview Question Generator, Notes, Coordination, Timeline */}
        <div className="lg:col-span-5 space-y-6">
          {/* AI Interview Question Generator */}
          {activeApp && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">AI Interview Question Generator</h2>
                  <p className="text-xs text-slate-500">Tailored to candidate skills, projects & role gaps</p>
                </div>
                {filteredQuestions.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={copyQuestionsMarkdown}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                      title="Copy Markdown"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={downloadQuestionsFile}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                      title="Download Report (.md)"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <select
                  value={qDifficulty}
                  onChange={(e) => setQDifficulty(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                >
                  {DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>Generate: {d}</option>
                  ))}
                </select>
                <button
                  onClick={handleGenerateQuestions}
                  disabled={generatingQ}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {generatingQ ? 'Generating...' : 'Generate Interview Questions'}
                </button>
              </div>

              <div className="flex gap-2">
                <select
                  value={qCategoryFilter}
                  onChange={(e) => setQCategoryFilter(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                >
                  <option value="All">All Categories</option>
                  {QUESTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={qDiffFilter}
                  onChange={(e) => setQDiffFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                >
                  <option value="All">All Levels</option>
                  {DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {filteredQuestions.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    No questions generated yet for this filter. Click "Generate Interview Questions" above.
                  </p>
                ) : (
                  filteredQuestions.map((q) => (
                    <div key={q.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-semibold">
                          {q.category}
                        </span>
                        <span className="text-[10px] font-medium text-slate-500">
                          {q.difficulty} • {q.skill_assessed}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-900 leading-relaxed">{q.question}</p>
                      {(q.evaluation_points || []).length > 0 && (
                        <ul className="text-[11px] text-slate-600 list-disc list-inside space-y-0.5">
                          {q.evaluation_points.map((pt, idx) => (
                            <li key={idx}>{pt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Interview Coordination (Human-approved) */}
          {activeApp && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <h2 className="text-sm font-semibold text-slate-900">Interview Coordination</h2>
                </div>
                <button
                  type="button"
                  onClick={handleLoadSlots}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Suggest Calendar Slots
                </button>
              </div>

              <form onSubmit={handleCreateScheduleDraft} className="space-y-2.5 text-xs">
                <input
                  value={interviewerName}
                  onChange={(e) => setInterviewerName(e.target.value)}
                  placeholder="Interviewer Name"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                  required
                />
                <input
                  type="email"
                  value={interviewerEmail}
                  onChange={(e) => setInterviewerEmail(e.target.value)}
                  placeholder="Interviewer Email"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                  required
                />
                {suggestedSlots.length > 0 ? (
                  <select
                    value={selectedSlot}
                    onChange={(e) => setSelectedSlot(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    {suggestedSlots.map((s) => (
                      <option key={s.slot} value={s.slot}>{s.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="datetime-local"
                    value={selectedSlot}
                    onChange={(e) => setSelectedSlot(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                    required
                  />
                )}
                <button
                  type="submit"
                  disabled={creatingDraft}
                  className="w-full py-1.5 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  {creatingDraft ? 'Drafting...' : 'Create Interview Draft (Requires Approval)'}
                </button>
              </form>

              {(activeApp.schedules || []).map((sch) => (
                <div key={sch.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{sch.interviewer_name}</span>
                    <StatusBadge status={sch.status === 'Confirmed' ? 'Interview' : 'Applied'} />
                  </div>
                  <div className="text-slate-600">{new Date(sch.scheduled_slot).toLocaleString()}</div>
                  {sch.meeting_link && (
                    <div className="text-blue-600 truncate">Link: {sch.meeting_link}</div>
                  )}
                  {sch.status === 'Pending Approval' && (
                    <button
                      onClick={() => handleConfirmSchedule(sch.id)}
                      disabled={confirmingScheduleId === sch.id}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-emerald-600 text-white font-medium hover:bg-emerald-700"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {confirmingScheduleId === sch.id ? 'Dispatching...' : 'Approve & Send Calendar Invite'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Recruiter Notes */}
          {activeApp && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-slate-900">Recruiter Notes</h2>
              </div>
              <form onSubmit={handleAddNote} className="space-y-2">
                <textarea
                  rows={2}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Add screening observation or interview feedback..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200"
                />
                <button
                  type="submit"
                  disabled={savingNote || !noteText.trim()}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  Save Note
                </button>
              </form>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {(activeApp.notes || []).map((n) => (
                  <div key={n.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                    <div className="flex justify-between text-slate-400 mb-1">
                      <span className="font-medium text-slate-700">{n.author}</span>
                      <span>{new Date(n.created_at + 'Z').toLocaleDateString()}</span>
                    </div>
                    <p className="text-slate-700">{n.note}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Activity Timeline */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Candidate Activity Timeline</h2>
            <div className="space-y-2 max-h-52 overflow-y-auto text-xs">
              {timeline.length === 0 ? (
                <p className="text-slate-400">No recorded events yet.</p>
              ) : (
                timeline.map((t) => (
                  <div key={t.id} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0">
                    <div>
                      <span className="font-medium text-slate-800">{t.actor}</span> •{' '}
                      <span className="font-mono text-[11px] text-slate-600">{t.action}</span>
                    </div>
                    <span className="text-slate-400 shrink-0">{new Date(t.created_at + 'Z').toLocaleDateString()}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Resume Preview Modal */}
      {showResumeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                Resume Preview — {candidate.original_filename || candidate.name}
              </span>
              <button onClick={closeResumePreview} className="text-xs px-3 py-1 rounded bg-slate-100 hover:bg-slate-200">
                Close
              </button>
            </div>
            <div className="flex-1 bg-slate-50 overflow-auto p-4">
              {candidate.resume_path ? (
                loadingPreview ? (
                  <div className="h-full flex items-center justify-center text-sm text-slate-500">
                    Loading secure PDF preview...
                  </div>
                ) : resumeBlobUrl ? (
                  <iframe
                    title="Resume PDF Preview"
                    src={resumeBlobUrl}
                    className="w-full h-full rounded-lg border border-slate-200 bg-white"
                  />
                ) : (
                  <div className="h-full flex items-center justify-center text-sm text-rose-600">
                    Unable to load PDF preview.
                  </div>
                )
              ) : (
                <pre className="whitespace-pre-wrap text-xs font-mono text-slate-700 bg-white p-5 rounded-lg border border-slate-200">
                  {candidate.raw_text || 'No resume text stored.'}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
