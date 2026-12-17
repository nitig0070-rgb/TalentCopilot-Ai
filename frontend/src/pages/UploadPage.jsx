import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertCircle,
  CopyCheck,
  X,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react';
import { apiClient } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { ScorePill } from '../components/StatusBadge.jsx';

export default function UploadPage() {
  const { addToast } = useToast();
  const fileInputRef = useRef(null);
  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [autoScreen, setAutoScreen] = useState(true);
  const [files, setFiles] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadResults, setUploadResults] = useState([]);

  useEffect(() => {
    apiClient.getJobs().then((res) => {
      const list = res.jobs || [];
      setJobs(list);
      if (list[0]) setSelectedJobId(String(list[0].id));
    }).catch(() => {});
  }, []);

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    const valid = [];
    for (const f of incoming) {
      if (!f.name.toLowerCase().endsWith('.pdf')) {
        addToast(`Rejected "${f.name}": only PDF files are supported.`, 'warning');
        continue;
      }
      if (f.size > 10 * 1024 * 1024) {
        addToast(`Rejected "${f.name}": exceeds 10 MB limit.`, 'warning');
        continue;
      }
      valid.push(f);
    }
    setFiles((prev) => [...prev, ...valid]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    addFiles(e.dataTransfer.files);
  };

  const removeFile = (idx) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpload = async () => {
    if (files.length === 0) {
      addToast('Please select at least one PDF resume.', 'warning');
      return;
    }

    setUploading(true);
    setProgress(0);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('resumes', f));
      if (selectedJobId) fd.append('jobId', selectedJobId);
      fd.append('autoScreen', String(autoScreen));

      const res = await apiClient.uploadResumes(fd, (evt) => {
        if (evt.total) {
          setProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      });

      setUploadResults(res.results || []);
      const { uploadedCount, duplicateCount, errorCount } = res.summary || {};
      addToast(
        `Processed ${files.length} file(s): ${uploadedCount} uploaded, ${duplicateCount} duplicate(s), ${errorCount} error(s).`,
        errorCount > 0 ? 'warning' : 'success'
      );
      setFiles([]);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Resume Upload & Parsing</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Upload multiple PDF resumes for SHA-256 duplicate detection, structured extraction, and optional instant AI screening.
        </p>
      </div>

      {/* Controls */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Job Opening</label>
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Store in talent pool only (no job linked)</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} ({j.status})
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoScreen}
                onChange={(e) => setAutoScreen(e.target.checked)}
                disabled={!selectedJobId}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Automatically run Candidate Matching Agent after parsing</span>
            </label>
          </div>
        </div>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`cursor-pointer border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
            dragActive ? 'border-blue-500 bg-blue-50/50' : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50/70'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,application/pdf"
            onChange={(e) => addFiles(e.target.files)}
            className="hidden"
          />
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
            <UploadCloud className="w-6 h-6" />
          </div>
          <p className="text-sm font-medium text-slate-900">
            Drag and drop PDF resumes here, or <span className="text-blue-600">browse files</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Up to 20 PDF files per batch • Max 10 MB per file • Magic-byte & SHA-256 verified
          </p>
        </div>

        {/* Security Notice */}
        <div className="flex items-start gap-2.5 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
          <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <span>
            Resumes are stored privately outside public web roots and treated strictly as untrusted data during AI parsing to prevent prompt injection.
          </span>
        </div>

        {/* Selected Queue */}
        {files.length > 0 && (
          <div className="space-y-2 pt-2">
            <div className="text-xs font-semibold text-slate-700">Queued Files ({files.length})</div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {files.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="truncate font-medium text-slate-800">{f.name}</span>
                    <span className="text-xs text-slate-400 shrink-0">{(f.size / 1024).toFixed(1)} KB</span>
                  </div>
                  <button onClick={() => removeFile(idx)} className="text-slate-400 hover:text-rose-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {uploading && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Uploading & running AI Resume Parser...</span>
                  <span>{progress}%</span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 transition-all duration-200" style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                onClick={handleUpload}
                disabled={uploading}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {uploading ? 'Processing Resumes...' : `Upload & Parse ${files.length} Resume(s)`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      {uploadResults.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Extraction & Screening Results</h2>
          <div className="space-y-3">
            {uploadResults.map((res, i) => (
              <div key={i} className="p-4 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {res.status === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                    ) : res.duplicate ? (
                      <CopyCheck className="w-4 h-4 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    )}
                    <span className="text-sm font-semibold text-slate-900">{res.filename}</span>
                    {res.duplicate && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                        SHA-256 Duplicate
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {(res.matchScore !== undefined && res.matchScore !== null) || res.screening ? (
                      <ScorePill score={res.matchScore ?? res.screening?.match_score} />
                    ) : null}
                    {res.candidateId && (
                      <Link
                        to={`/candidates/${res.candidateId}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                      >
                        Open Profile <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                  </div>
                </div>

                {res.error ? (
                  <p className="text-xs text-rose-700">{res.error}</p>
                ) : (
                  <div className="text-xs text-slate-600 space-y-1">
                    {res.message && <p className="text-amber-800">{res.message}</p>}
                    {res.candidate && (
                      <p>
                        <span className="font-medium text-slate-800">{res.candidate.name || 'Name unknown'}</span>
                        {res.candidate.email ? ` • ${res.candidate.email}` : ' • Email unknown'}
                        {res.candidate.skills?.length ? ` • Skills: ${res.candidate.skills.slice(0, 6).join(', ')}` : ''}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
