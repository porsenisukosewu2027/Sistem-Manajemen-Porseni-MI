import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  ClipboardList,
  FileCheck,
  LayoutDashboard,
  LogOut,
  Medal,
  Menu,
  RotateCcw,
  Swords,
  Trophy,
  UserCog,
  UserPlus,
  X,
} from 'lucide-react';
import AuthGateView from './components/AuthGateView.tsx';
import CertificatesView from './components/CertificatesView.tsx';
import DashboardView from './components/DashboardView.tsx';
import DocumentsView from './components/DocumentsView.tsx';
import JudgingView from './components/JudgingView.tsx';
import MatchScoringView from './components/MatchScoringView.tsx';
import RecapView from './components/RecapView.tsx';
import RegistrationView, { type BatchParticipantEntry } from './components/RegistrationView.tsx';
import StandingsView from './components/StandingsView.tsx';
import UsersView from './components/UsersView.tsx';
import { PORSENI_LOGO_URL } from './data/juknis.ts';
import { createInitialSeedDatabase } from './data/seed.ts';
import type {
  BeritaAcaraMeta,
  CategoryGender,
  CertificateSettings,
  CriteriaScoreEntry,
  Madrasah,
  MatchRecord,
  Participant,
  PorseniDatabase,
  SKConfig,
  UserAccount,
} from './types.ts';
import {
  ROLE_LABELS,
  canEditCertificateTemplate,
  canEditSkDocument,
  canVerifyParticipantStatus,
  getAllowedFieldScope,
  getAllowedTabs,
  type NavTab,
} from './utils/roles.ts';
import {
  type AllBranchWinnerItem,
  type GeneralStandingRow,
  computeAllResultsAndStandings,
} from './utils/scoring.ts';

interface NavItem {
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard },
  { id: 'registration', label: 'Pendaftaran Kolektif', icon: UserPlus },
  { id: 'recap', label: 'Rekap Peserta', icon: ClipboardList },
  { id: 'judging', label: 'Penilaian Lomba', icon: Medal },
  { id: 'matches', label: 'Skor Pertandingan', icon: Swords },
  { id: 'standings', label: 'Juara Umum', icon: Trophy },
  { id: 'documents', label: 'Berita Acara & SK', icon: FileCheck },
  { id: 'certificates', label: 'Cetak E-Sertifikat', icon: Award },
  { id: 'users', label: 'Akun Pengguna', icon: UserCog },
];

interface ServerDbPayload {
  db: PorseniDatabase;
  standings: GeneralStandingRow[];
  branchResults: AllBranchWinnerItem[];
}

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [db, setDb] = useState<PorseniDatabase>(() => createInitialSeedDatabase());
  const [serverStandings, setServerStandings] = useState<GeneralStandingRow[] | null>(null);
  const [serverBranchResults, setServerBranchResults] = useState<AllBranchWinnerItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = useCallback(() => {
    setAuthToken(null);
    setCurrentUser(null);
    setActiveTab('dashboard');
    setServerStandings(null);
    setServerBranchResults(null);
    setSyncError(null);
  }, []);

  const applyServerPayload = useCallback((payload: ServerDbPayload) => {
    setDb(payload.db);
    setServerStandings(payload.standings);
    setServerBranchResults(payload.branchResults);
    setSyncError(null);
  }, []);

  useEffect(() => {
    if (!authToken || !currentUser) return;
    let active = true;
    setLoading(true);
    fetch('/api/db', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          if (active) handleLogout();
          return null;
        }
        if (!res.ok) throw new Error('Gagal memuat data Porseni');
        return (await res.json()) as ServerDbPayload;
      })
      .then((payload) => {
        if (active && payload) {
          applyServerPayload(payload);
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) {
          setSyncError('Gagal memuat data dari server.');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [authToken, currentUser, applyServerPayload, handleLogout]);

  async function apiRequest(
    url: string,
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    body?: unknown
  ): Promise<{ ok: boolean; error?: string; payload?: ServerDbPayload }> {
    if (!authToken) return { ok: false, error: 'Sesi tidak valid.' };
    setSyncError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401) {
        handleLogout();
        return { ok: false, error: 'Sesi berakhir. Silakan masuk kembali.' };
      }
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal menyimpan perubahan.';
        setSyncError(msg);
        return { ok: false, error: msg };
      }
      if (data && data.db) {
        applyServerPayload(data as ServerDbPayload);
        return { ok: true, payload: data as ServerDbPayload };
      }
      return { ok: true };
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setSyncError(msg);
      return { ok: false, error: msg };
    }
  }

  async function handleBatchRegister(
    madrasahId: string,
    entries: BatchParticipantEntry[]
  ): Promise<string | null> {
    const res = await apiRequest('/api/participants/batch', 'POST', { madrasahId, entries });
    return res.ok ? null : res.error ?? 'Gagal mendaftarkan peserta.';
  }

  async function handleUpdateParticipant(participantId: string, patch: Partial<Participant>) {
    await apiRequest(`/api/participants/${participantId}`, 'PATCH', patch);
  }

  async function handleDeleteParticipant(participantId: string) {
    await apiRequest(`/api/participants/${participantId}`, 'DELETE');
  }

  async function handleRandomizeDraw(branchId: string, category: 'all' | CategoryGender) {
    await apiRequest('/api/participants/randomize-draw', 'POST', { branchId, category });
  }

  async function handleCreateMadrasah(data: Omit<Madrasah, 'id'>): Promise<string | null> {
    const res = await apiRequest('/api/madrasahs', 'POST', data);
    if (!res.ok || !res.payload) return null;
    const list = res.payload.db.madrasahs;
    return list[list.length - 1]?.id ?? null;
  }

  async function handleUpdateMadrasah(id: string, patch: Partial<Madrasah>) {
    await apiRequest(`/api/madrasahs/${id}`, 'PUT', patch);
  }

  async function handleSaveScores(
    branchId: string,
    category: CategoryGender,
    payload: { scoresPatch?: Record<string, CriteriaScoreEntry>; resetBranch?: boolean }
  ) {
    await apiRequest('/api/scores/branch', 'PUT', {
      branchId,
      category,
      ...payload,
    });
  }

  async function handleSaveMatches(
    branchId: string,
    category: CategoryGender,
    matches: MatchRecord[]
  ) {
    await apiRequest('/api/matches/branch', 'PUT', { branchId, category, matches });
  }

  async function handleSaveBeritaAcara(meta: BeritaAcaraMeta) {
    await apiRequest('/api/documents/berita-acara', 'PUT', meta);
  }

  async function handleSaveSk(skConfig: SKConfig) {
    await apiRequest('/api/documents/sk', 'PUT', skConfig);
  }

  async function handleSaveCertSettings(certSettings: CertificateSettings) {
    await apiRequest('/api/certificates/settings', 'PUT', certSettings);
  }

  async function handleResetSeed() {
    await apiRequest('/api/db/reset-seed', 'POST');
  }

  const fallbackComputed = useMemo(
    () => computeAllResultsAndStandings(db.madrasahs, db.participants, db.scores, db.matches),
    [db.madrasahs, db.participants, db.scores, db.matches]
  );

  const standings = serverStandings ?? fallbackComputed.standings;
  const branchResults = serverBranchResults ?? fallbackComputed.branchResults;

  if (!authToken || !currentUser) {
    return (
      <AuthGateView
        onAuthenticated={(token, user) => {
          setAuthToken(token);
          setCurrentUser(user);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const allowedTabs = getAllowedTabs(currentUser.role);
  const allowedField = getAllowedFieldScope(currentUser.role);
  const visibleNavItems = ALL_NAV_ITEMS.filter((item) => allowedTabs.includes(item.id));
  const safeActiveTab = allowedTabs.includes(activeTab) ? activeTab : 'dashboard';
  const activeNav =
    visibleNavItems.find((item) => item.id === safeActiveTab) ?? visibleNavItems[0];

  const quickCta = allowedTabs.includes('registration')
    ? {
        target: (safeActiveTab === 'registration' ? 'certificates' : 'registration') as NavTab,
        label:
          safeActiveTab === 'registration' ? 'Buka E-Sertifikat' : 'Daftar Peserta Kolektif',
      }
    : {
        target: (safeActiveTab === 'judging' ? 'standings' : 'judging') as NavTab,
        label: safeActiveTab === 'judging' ? 'Pantau Medali & Juara' : 'Input Nilai Juri',
      };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="p-5 border-b border-slate-100 flex items-center gap-3">
          <img
            src={PORSENI_LOGO_URL}
            alt="Logo Porseni MI Sukosewu 2027"
            className="w-10 h-10 object-contain shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">PORSENI MI 2027</div>
            <div className="text-xs text-slate-500 truncate">Kec. Sukosewu</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = safeActiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 text-xs space-y-3">
          <div className="space-y-0.5">
            <div className="font-semibold text-slate-900 truncate">{currentUser.fullName}</div>
            <div className="text-emerald-700 font-medium truncate">
              {ROLE_LABELS[currentUser.role]}
            </div>
            <div className="text-slate-400 font-mono-num truncate">@{currentUser.username}</div>
          </div>

          <div className="flex flex-col gap-1.5 pt-1">
            {currentUser.role === 'admin' && (
              <button
                type="button"
                onClick={() => void handleResetSeed()}
                className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Data Contoh
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 text-red-600 hover:text-red-700 font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Keluar Akun
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src={PORSENI_LOGO_URL}
                  alt="Logo Porseni"
                  className="w-8 h-8 object-contain"
                />
                <span className="text-sm font-bold text-slate-900">PORSENI MI 2027</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = safeActiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-800 font-semibold'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-100 text-xs space-y-2">
              <div className="font-semibold text-slate-900 truncate">{currentUser.fullName}</div>
              <div className="text-emerald-700 font-medium">{ROLE_LABELS[currentUser.role]}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-red-600 font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Keluar Akun
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="no-print bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>Porseni MI Sukosewu 2027</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{activeNav?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {syncError && <span className="text-xs text-red-600">{syncError}</span>}
            <button
              type="button"
              onClick={() => setActiveTab(quickCta.target)}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {quickCta.label}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((k) => (
                  <div
                    key={k}
                    className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : safeActiveTab === 'dashboard' ? (
            <DashboardView
              db={db}
              currentUser={currentUser}
              allowedTabs={allowedTabs}
              standings={standings}
              branchResults={branchResults}
              onNavigate={setActiveTab}
            />
          ) : safeActiveTab === 'registration' ? (
            <RegistrationView
              db={db}
              currentUser={currentUser}
              onBatchRegister={handleBatchRegister}
              onUpdateParticipant={handleUpdateParticipant}
              onDeleteParticipant={handleDeleteParticipant}
              onCreateMadrasah={handleCreateMadrasah}
              onUpdateMadrasah={handleUpdateMadrasah}
            />
          ) : safeActiveTab === 'recap' ? (
            <RecapView
              db={db}
              allowedField={allowedField}
              canViewFullRecaps={currentUser.role === 'admin' || currentUser.role === 'panitia'}
              canVerifyStatus={canVerifyParticipantStatus(currentUser.role)}
              onUpdateParticipant={handleUpdateParticipant}
              onRandomizeDraw={handleRandomizeDraw}
            />
          ) : safeActiveTab === 'judging' ? (
            <JudgingView
              db={db}
              allowedField={allowedField}
              onSaveScores={handleSaveScores}
            />
          ) : safeActiveTab === 'matches' ? (
            <MatchScoringView db={db} onSaveMatches={handleSaveMatches} />
          ) : safeActiveTab === 'standings' ? (
            <StandingsView standings={standings} branchResults={branchResults} />
          ) : safeActiveTab === 'documents' ? (
            <DocumentsView
              db={db}
              allowedField={allowedField}
              canEditSk={canEditSkDocument(currentUser.role)}
              onSaveBeritaAcara={handleSaveBeritaAcara}
              onSaveSk={handleSaveSk}
              standings={standings}
              branchResults={branchResults}
            />
          ) : safeActiveTab === 'certificates' ? (
            <CertificatesView
              db={db}
              canEditTemplate={canEditCertificateTemplate(currentUser.role)}
              lockedMadrasahId={
                currentUser.role === 'lembaga' ? currentUser.madrasahId : undefined
              }
              onSaveCertSettings={handleSaveCertSettings}
              branchResults={branchResults}
            />
          ) : (
            <UsersView
              token={authToken}
              currentUser={currentUser}
              madrasahs={db.madrasahs}
            />
          )}
        </main>
      </div>
    </div>
  );
}
