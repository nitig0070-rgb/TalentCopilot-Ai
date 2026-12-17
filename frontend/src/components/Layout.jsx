import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Briefcase,
  UploadCloud,
  Users,
  Plug,
  Sparkles,
  Menu,
  X,
  ShieldCheck,
  LogOut,
} from 'lucide-react';
import { apiClient } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/jobs', label: 'Job Descriptions', icon: Briefcase },
  { to: '/upload', label: 'Resume Upload', icon: UploadCloud },
  { to: '/candidates', label: 'Candidates', icon: Users },
  { to: '/integrations', label: 'MCP & Connectors', icon: Plug },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [health, setHealth] = useState(null);
  const { recruiter, logout } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    apiClient.getHealth().then(setHealth).catch(() => {});
  }, []);

  const handleLogout = async () => {
    await logout();
    addToast('Signed out securely.', 'info');
    navigate('/login', { replace: true });
  };

  const initials = (recruiter?.name || 'R')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'R';

  const aiMode = health?.ai?.mode || 'demo_fallback';
  const isLiveAi =
    (aiMode === 'groq' && health?.ai?.configured) ||
    aiMode === 'claude' ||
    (aiMode === 'ollama' && health?.ai?.reachable !== false && health?.ai?.modelInstalled !== false);
  const aiBadgeLabel =
    aiMode === 'groq'
      ? health?.ai?.configured
        ? 'GroqCloud'
        : 'Groq Key Missing'
      : aiMode === 'ollama'
        ? health?.ai?.reachable === false
          ? 'Ollama Offline'
          : health?.ai?.modelInstalled === false
            ? 'Model Missing'
            : 'Ollama Local'
        : aiMode === 'claude'
          ? 'Claude Live'
          : 'Demo Fallback';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shadow-sm">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-white">TalentPilot AI</div>
              <div className="text-[11px] text-slate-400">Recruitment Copilot</div>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <div className="rounded-lg bg-slate-800/80 p-3 border border-slate-700/60">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-medium">AI Engine</span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  isLiveAi
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isLiveAi ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                {aiBadgeLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5 truncate">
              {health?.ai?.model || 'mistral:latest'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 px-1">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>Human-in-the-loop authority</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">Intelligent ATS Workspace</span>
              <span>•</span>
              <span>Explainable Screening & Interview Copilot</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {health && aiMode === 'demo_fallback' && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                Demo AI Mode (configure GROQ_API_KEY, Ollama, or ANTHROPIC_API_KEY in backend/.env)
              </span>
            )}
            {health && aiMode === 'groq' && !health?.ai?.configured && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-rose-50 text-rose-800 border border-rose-200">
                GROQ_API_KEY missing in backend/.env
              </span>
            )}
            {health && aiMode === 'groq' && health?.ai?.configured && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                GroqCloud Active: {health?.ai?.model}
              </span>
            )}
            {health && aiMode === 'ollama' && health?.ai?.reachable === false && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-rose-50 text-rose-800 border border-rose-200">
                Ollama Offline — start Ollama on {health?.ai?.baseUrl}
              </span>
            )}
            {health && aiMode === 'ollama' && health?.ai?.reachable !== false && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                Local LLM Active: Ollama ({health?.ai?.model})
              </span>
            )}
            <div className="flex items-center gap-2.5 pl-3 border-l border-slate-200">
              <div className="w-7 h-7 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center">
                {initials}
              </div>
              <div className="hidden sm:block text-xs">
                <div className="font-medium text-slate-800">{recruiter?.name || 'Recruiter'}</div>
                <div className="text-[11px] text-slate-400 truncate max-w-[160px]">
                  {recruiter?.company || recruiter?.email || 'Recruiter'}
                </div>
              </div>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
