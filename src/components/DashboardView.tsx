import {
  Award,
  Calendar,
  ClipboardCheck,
  FileText,
  Medal,
  School,
  Trophy,
  Users,
} from 'lucide-react';
import {
  COMPETITION_BRANCHES,
  JADWAL_PORSENI,
  PORSENI_EVENT_INFO,
  PORSENI_LOGO_URL,
} from '../data/juknis.ts';
import type { AllBranchWinnerItem, GeneralStandingRow } from '../utils/scoring.ts';
import { ROLE_LABELS, type NavTab } from '../utils/roles.ts';
import type { PorseniDatabase, UserAccount } from '../types.ts';

export type { NavTab };

interface DashboardViewProps {
  db: PorseniDatabase;
  currentUser: UserAccount;
  allowedTabs: NavTab[];
  standings: GeneralStandingRow[];
  branchResults: AllBranchWinnerItem[];
  onNavigate: (tab: NavTab) => void;
}

export default function DashboardView({
  db,
  currentUser,
  allowedTabs,
  standings,
  branchResults,
  onNavigate,
}: DashboardViewProps) {
  const isLembaga = currentUser.role === 'lembaga';
  const totalMadrasah = db.madrasahs.length;
  const activeParticipants = db.participants.filter((p) => p.status !== 'diskualifikasi');
  const verifiedParticipants = activeParticipants.filter((p) => p.status === 'terverifikasi');
  const completedCategories = branchResults.filter((b) => b.winners.length > 0).length;
  const totalCategories = branchResults.length;
  const leader = standings[0];
  const ownMadrasahStanding = isLembaga
    ? standings.find((s) => s.madrasah.id === currentUser.madrasahId)
    : undefined;

  const sportBranches = COMPETITION_BRANCHES.filter((b) => b.field === 'olahraga');
  const artBranches = COMPETITION_BRANCHES.filter((b) => b.field === 'seni');

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-6">
            <div className="w-24 h-24 shrink-0 rounded-xl bg-slate-50 border border-slate-200 p-2 flex items-center justify-center">
              <img
                src={PORSENI_LOGO_URL}
                alt="Logo Resmi Porseni MI Kecamatan Sukosewu 2027"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>KKMI &amp; KKG MI Kecamatan Sukosewu</span>
                <span aria-hidden="true">·</span>
                <span>{PORSENI_EVENT_INFO.executionWindow}</span>
                <span aria-hidden="true">·</span>
                <span>Sekretariat MI Fathul Ulum Sukosewu</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-semibold">
                  Masuk sebagai {ROLE_LABELS[currentUser.role]}
                </span>
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Pekan Olahraga dan Seni MI Kecamatan Sukosewu 2027
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                “{PORSENI_EVENT_INFO.theme}”
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {allowedTabs.includes('registration') && (
              <button
                type="button"
                onClick={() => onNavigate('registration')}
                className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Pendaftaran Kolektif MI
              </button>
            )}
            {allowedTabs.includes('judging') && !allowedTabs.includes('registration') && (
              <button
                type="button"
                onClick={() => onNavigate('judging')}
                className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Input Penilaian Lomba
              </button>
            )}
            {allowedTabs.includes('certificates') ? (
              <button
                type="button"
                onClick={() => onNavigate('certificates')}
                className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cetak E-Sertifikat
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('standings')}
                className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Pantau Medali &amp; Juara
              </button>
            )}
          </div>
        </div>
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {isLembaga ? 'Peringkat Kontingen Anda' : 'Kontingen Lembaga MI'}
            </span>
            <School className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            {isLembaga && ownMadrasahStanding ? (
              <>
                <span className="text-3xl font-bold font-mono-num text-slate-900">
                  #{ownMadrasahStanding.rank}
                </span>
                <span className="text-xs text-slate-500">
                  {ownMadrasahStanding.totalPoints} poin ({ownMadrasahStanding.gold}E ·{' '}
                  {ownMadrasahStanding.silver}P · {ownMadrasahStanding.bronze}Pr)
                </span>
              </>
            ) : (
              <>
                <span className="text-3xl font-bold font-mono-num text-slate-900">
                  {totalMadrasah}
                </span>
                <span className="text-xs text-slate-500">madrasah terdaftar</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {isLembaga ? 'Peserta MI Anda' : 'Peserta Aktif & Verifikasi'}
            </span>
            <Users className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono-num text-slate-900">
              {activeParticipants.length}
            </span>
            <span className="text-xs text-slate-500">
              ({verifiedParticipants.length} terverifikasi)
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Progres Hasil Kategori</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono-num text-slate-900">
              {completedCategories}
            </span>
            <span className="text-xs text-slate-500">dari {totalCategories} kategori Pa/Pi</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Puncak Klasemen Sementara</span>
            <Trophy className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-3">
            {leader && leader.totalPoints > 0 ? (
              <>
                <div className="text-base font-bold text-slate-900 truncate">
                  {leader.madrasah.name}
                </div>
                <div className="text-xs font-mono-num text-slate-600 mt-0.5">
                  {leader.totalPoints} poin · {leader.gold} Emas · {leader.silver} Perak ·{' '}
                  {leader.bronze} Perunggu
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-500">Belum ada perolehan medali</div>
            )}
          </div>
        </div>
      </section>

      {/* Main Split: Standings Preview & Juknis Schedule */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Klasemen Kontingen Sementara</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Konversi poin Juknis: Juara 1 (5) · Juara 2 (3) · Juara 3 (1)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('standings')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lihat Klasemen Lengkap
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">Peringkat</th>
                  <th className="py-2.5 px-3">Lembaga MI</th>
                  <th className="py-2.5 px-2 text-right">Emas</th>
                  <th className="py-2.5 px-2 text-right">Perak</th>
                  <th className="py-2.5 px-2 text-right">Perunggu</th>
                  <th className="py-2.5 pl-3 text-right">Total Poin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {standings.slice(0, 6).map((row) => (
                  <tr key={row.madrasah.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-mono-num font-semibold text-slate-700">
                      #{row.rank}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {row.madrasah.name}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-amber-700 font-semibold">
                      {row.gold}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-slate-600 font-semibold">
                      {row.silver}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-orange-700 font-semibold">
                      {row.bronze}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono-num font-bold text-emerald-700">
                      {row.totalPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Tahapan Jadwal Porseni 2027</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sesuai Bab II C Buku Petunjuk Teknis
              </p>
            </div>
            <Calendar className="w-4 h-4 text-slate-400" />
          </div>
          <div className="divide-y divide-slate-100">
            {JADWAL_PORSENI.map((item) => (
              <div key={item.no} className="py-2.5 flex items-start justify-between gap-4 text-sm">
                <div className="flex items-start gap-2.5">
                  <span className="font-mono-num text-xs font-semibold text-slate-400 pt-0.5">
                    0{item.no}.
                  </span>
                  <span className="text-slate-800">{item.kegiatan}</span>
                </div>
                <span className="text-xs font-mono-num text-slate-600 whitespace-nowrap shrink-0 pt-0.5">
                  {item.waktu}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Cabang Directory & Quick Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                10 Cabang Olahraga (Juara I, II, III)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Voly Mini, Tenis Meja, Bulutangkis &amp; Futsal menerapkan Juara III Bersama
              </p>
            </div>
            {allowedTabs.includes('matches') && (
              <button
                type="button"
                onClick={() => onNavigate('matches')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Buka Skor Pertandingan
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 text-sm">
            {sportBranches.map((b, i) => {
              const count = activeParticipants.filter((p) => p.branchId === b.id).length;
              return (
                <div key={b.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono-num text-xs text-slate-400 mr-2">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="font-medium text-slate-900">{b.name}</span>
                    <span className="text-xs text-slate-500 ml-2">
                      · {b.venue} · {b.scheduleDate}
                    </span>
                  </div>
                  <span className="text-xs font-mono-num text-slate-600 whitespace-nowrap shrink-0">
                    {count} peserta
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                9 Cabang Seni (Penilaian 2 Juri)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Juara I, II, III dan Harapan I, II, III Putra &amp; Putri
              </p>
            </div>
            {allowedTabs.includes('judging') && (
              <button
                type="button"
                onClick={() => onNavigate('judging')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Buka Panel Penilaian
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 text-sm">
            {artBranches.map((b, i) => {
              const count = activeParticipants.filter((p) => p.branchId === b.id).length;
              return (
                <div key={b.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono-num text-xs text-slate-400 mr-2">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="font-medium text-slate-900">{b.name}</span>
                    <span className="text-xs text-slate-500 ml-2">
                      · {b.criteria.length} kriteria · {b.venue}
                    </span>
                  </div>
                  <span className="text-xs font-mono-num text-slate-600 whitespace-nowrap shrink-0">
                    {count} peserta
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Shortcut Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {allowedTabs.includes('judging') && (
          <button
            type="button"
            onClick={() => onNavigate('judging')}
            className="text-left bg-white hover:bg-slate-50 border border-slate-200 rounded-xl p-5 transition-colors cursor-pointer"
          >
            <Medal className="w-5 h-5 text-emerald-700 mb-2" />
            <div className="text-sm font-bold text-slate-900">Format Penilaian 2 Juri</div>
            <p className="text-xs text-slate-600 mt-1">
              Input skor Juri I &amp; II per kriteria Juknis atau cetak blangko rekapitulasi resmi.
            </p>
          </button>
        )}

        {allowedTabs.includes('documents') && (
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="text-left bg-white hover:bg-slate-50 border border-slate-200 rounded-xl p-5 transition-colors cursor-pointer"
          >
            <FileText className="w-5 h-5 text-emerald-700 mb-2" />
            <div className="text-sm font-bold text-slate-900">Berita Acara &amp; SK Hasil</div>
            <p className="text-xs text-slate-600 mt-1">
              Terbitkan Berita Acara per bidang lomba dan SK Penetapan Juara Porseni 2027.
            </p>
          </button>
        )}

        {allowedTabs.includes('certificates') && (
          <button
            type="button"
            onClick={() => onNavigate('certificates')}
            className="text-left bg-white hover:bg-slate-50 border border-slate-200 rounded-xl p-5 transition-colors cursor-pointer"
          >
            <Award className="w-5 h-5 text-emerald-700 mb-2" />
            <div className="text-sm font-bold text-slate-900">E-Sertifikat Peserta &amp; Juara</div>
            <p className="text-xs text-slate-600 mt-1">
              Cetak massal piagam penghargaan untuk seluruh peserta dan pemenang lomba.
            </p>
          </button>
        )}
      </section>
    </div>
  );
}
