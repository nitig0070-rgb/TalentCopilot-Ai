import axios from 'axios';

const TOKEN_STORAGE_KEY = 'talentpilot_auth_token';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota/SSR errors
  }
}

export function clearStoredToken() {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

const api = axios.create({
  baseURL: '/api',
  timeout: 250000,
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const status = err?.response?.status;
    const reqUrl = err?.config?.url || '';
    if (status === 401 && !reqUrl.includes('/auth/login') && !reqUrl.includes('/auth/register')) {
      clearStoredToken();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('talentpilot:unauthorized'));
      }
    }
    const { details, error } = err.response?.data ?? {};
    const detailText = Array.isArray(details)
      ? details.map((item) => typeof item === 'string' ? item : item?.message)
          .filter((item) => typeof item === 'string').join('; ')
      : '';
    const message = status === 404 && ['/auth/register', '/auth/login'].includes(reqUrl)
      ? 'The sign-in service is unavailable. Please try again later.'
      : [detailText, error, error?.message, err.message].find(
          (value) => typeof value === 'string' && value.trim()
        ) || 'Network request failed';
    return Promise.reject(new Error(message));
  }
);

export const apiClient = {
  getHealth: () => api.get('/health').then((r) => r.data),

  // Recruiter Authentication
  registerRecruiter: (payload) => api.post('/auth/register', payload).then((r) => r.data),
  loginRecruiter: (payload) => api.post('/auth/login', payload).then((r) => r.data),
  getCurrentRecruiter: () => api.get('/auth/me').then((r) => r.data),
  logoutRecruiter: () => api.post('/auth/logout').then((r) => r.data),

  // Dashboard
  getDashboardStats: (params = {}) => api.get('/dashboard/stats', { params }).then((r) => r.data),

  // Jobs
  getJobs: (params = {}) => api.get('/jobs', { params }).then((r) => r.data),
  getJob: (id) => api.get(`/jobs/${id}`).then((r) => r.data),
  createJob: (payload) => api.post('/jobs', payload).then((r) => r.data),
  updateJob: (id, payload) => api.put(`/jobs/${id}`, payload).then((r) => r.data),
  deleteJob: (id) => api.delete(`/jobs/${id}`).then((r) => r.data),
  analyzeJob: (id) => api.post(`/jobs/${id}/analyze`).then((r) => r.data),

  // Resumes
  uploadResumes: (formData, onUploadProgress) =>
    api.post('/resumes/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    }).then((r) => r.data),
  getResumes: () => api.get('/resumes').then((r) => r.data),
  fetchResumeBlobUrl: async (candidateId) => {
    const res = await api.get(`/resumes/${candidateId}/file`, { responseType: 'blob' });
    return URL.createObjectURL(res.data);
  },

  // Candidates
  getCandidates: (params = {}) => api.get('/candidates', { params }).then((r) => r.data),
  getCandidate: (id) => api.get(`/candidates/${id}`).then((r) => r.data),
  compareCandidates: (ids) => api.get('/candidates/compare', { params: { ids: ids.join(',') } }).then((r) => r.data),
  updateCandidateStatus: (id, payload) => api.put(`/candidates/${id}/status`, payload).then((r) => r.data),
  addCandidateNote: (id, payload) => api.post(`/candidates/${id}/notes`, payload).then((r) => r.data),
  downloadCsvReport: async (params = {}) => {
    const res = await api.get('/candidates/export/csv', { params, responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'candidates_report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Screening
  runJobScreening: (jobId, payload = {}) => api.post(`/screening/${jobId}/run`, payload).then((r) => r.data),
  runApplicationScreening: (applicationId, payload = {}) =>
    api.post(`/screening/application/${applicationId}/run`, payload).then((r) => r.data),
  getJobScreeningResults: (jobId) => api.get(`/screening/${jobId}/results`).then((r) => r.data),

  // Interviews
  generateInterviewQuestions: (applicationId, payload) =>
    api.post(`/interviews/${applicationId}/generate`, payload).then((r) => r.data),
  getInterviewQuestions: (applicationId, params = {}) =>
    api.get(`/interviews/${applicationId}/questions`, { params }).then((r) => r.data),
  getSuggestedSlots: (applicationId, preferredDate) =>
    api.get(`/interviews/${applicationId}/slots`, { params: { preferredDate } }).then((r) => r.data),
  createInterviewDraft: (applicationId, payload) =>
    api.post(`/interviews/${applicationId}/schedule`, payload).then((r) => r.data),
  confirmInterviewSchedule: (scheduleId) =>
    api.post(`/interviews/schedule/${scheduleId}/confirm`).then((r) => r.data),

  // Connectors
  getConnectorsStatus: () => api.get('/connectors/status').then((r) => r.data),
  testN8nConnector: () => api.post('/connectors/n8n/test').then((r) => r.data),
};
