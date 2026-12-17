import { useEffect, useState } from 'react';
import { Plug, Terminal, Send, CheckCircle2, AlertTriangle, Cpu } from 'lucide-react';
import { apiClient } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';

const MCP_TOOLS = [
  { name: 'get_job_details', access: 'Read', desc: 'Fetch job description, requirements, and configurable weights.' },
  { name: 'get_candidate_details', access: 'Read', desc: 'Retrieve structured candidate profile without exposing raw PII text.' },
  { name: 'search_candidates', access: 'Read', desc: 'Search candidates by skill, name, status, or jobId.' },
  { name: 'get_candidate_screening_results', access: 'Read', desc: 'Fetch explainable match scores, evidence, and unknown-field flags.' },
  { name: 'update_candidate_status', access: 'Authorized Write', desc: 'Update pipeline status (requires valid RECRUITER_API_TOKEN).' },
  { name: 'generate_interview_questions', access: 'Authorized Write', desc: 'Invoke Interview Question Agent (requires valid RECRUITER_API_TOKEN).' },
];

export default function IntegrationsPage() {
  const { addToast } = useToast();
  const [health, setHealth] = useState(null);
  const [connectors, setConnectors] = useState(null);
  const [testingN8n, setTestingN8n] = useState(false);

  useEffect(() => {
    apiClient.getHealth().then(setHealth).catch(() => {});
    apiClient.getConnectorsStatus().then((r) => setConnectors(r.connectors)).catch(() => {});
  }, []);

  const handleTestN8n = async () => {
    setTestingN8n(true);
    try {
      const res = await apiClient.testN8nConnector();
      addToast(
        res.simulated
          ? 'n8n ran in Mock mode (set N8N_WEBHOOK_URL in backend/.env for live webhook delivery).'
          : `n8n webhook delivered (HTTP ${res.statusCode}).`,
        res.simulated ? 'info' : 'success'
      );
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setTestingN8n(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">MCP Server & External Connectors</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Transparent status of Anthropic Claude AI mode, official Model Context Protocol tools, and modular integrations.
        </p>
      </div>

      {/* AI Provider Status */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {health?.ai?.provider || 'Multi-Agent AI Orchestrator'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configured Model: <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">{health?.ai?.model || 'mistral:latest'}</code>
              {health?.ai?.baseUrl ? ` @ ${health.ai.baseUrl}` : ''}
            </p>
          </div>
        </div>
        {health?.ai?.mode === 'groq' ? (
          health?.ai?.configured ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4" /> GroqCloud API Connected
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4" /> GROQ_API_KEY Missing
            </span>
          )
        ) : health?.ai?.mode === 'ollama' ? (
          health?.ai?.reachable === false ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4" /> Ollama Server Offline
            </span>
          ) : health?.ai?.modelInstalled === false ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4" /> Model Not Installed ({health?.ai?.model})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4" /> Ollama Local Connected
            </span>
          )
        ) : health?.ai?.mode === 'claude' ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
            <CheckCircle2 className="w-4 h-4" /> Live Claude API Connected
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4" /> Demo Fallback Active
          </span>
        )}
      </div>

      {/* MCP Server Section */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">Model Context Protocol (MCP) Server</h2>
          </div>
          <code className="text-xs font-mono bg-slate-100 px-2.5 py-1 rounded text-slate-700">
            npm --prefix backend run mcp
          </code>
        </div>
        <p className="text-xs text-slate-600">
          Implemented using the official <code className="font-mono">@modelcontextprotocol/sdk</code> over stdio transport, isolated from internal REST routes and enforcing token authorization for mutating actions.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {MCP_TOOLS.map((t) => (
            <div key={t.name} className="p-3 rounded-lg border border-slate-200 bg-slate-50/50">
              <div className="flex items-center justify-between">
                <code className="text-xs font-mono font-semibold text-slate-900">{t.name}</code>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    t.access === 'Read' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {t.access}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">{t.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* External Connectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {connectors &&
          Object.entries(connectors).map(([key, c]) => (
            <div key={key} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Plug className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-semibold text-slate-900">{c.name}</h3>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                    c.live
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {c.live ? 'Live Configured' : 'Mock Demonstration'}
                </span>
              </div>
              <ul className="text-xs text-slate-600 space-y-1 list-disc list-inside">
                {c.capabilities.map((cap) => (
                  <li key={cap}>{cap}</li>
                ))}
              </ul>
              {key === 'n8n' && (
                <button
                  onClick={handleTestN8n}
                  disabled={testingN8n}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                >
                  <Send className="w-3.5 h-3.5" />
                  {testingN8n ? 'Triggering...' : 'Trigger Test Event'}
                </button>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
