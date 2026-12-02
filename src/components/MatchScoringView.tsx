import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Swords,
  Trash2,
  Trophy,
} from 'lucide-react';
import { COMPETITION_BRANCHES, getBranchById } from '../data/juknis.ts';
import type { CategoryGender, MatchRecord, PorseniDatabase } from '../types.ts';
import {
  computeBranchCategoryWinners,
  computeChessStandings,
  formatMatchScore,
} from '../utils/scoring.ts';

interface MatchScoringViewProps {
  db: PorseniDatabase;
  onSaveMatches: (
    branchId: string,
    category: CategoryGender,
    matches: MatchRecord[]
  ) => Promise<void>;
}

export default function MatchScoringView({ db, onSaveMatches }: MatchScoringViewProps) {
  const matchBranches = useMemo(
    () =>
      COMPETITION_BRANCHES.filter(
        (b) => b.scoringMode === 'bracket_knockout' || b.scoringMode === 'swiss_chess'
      ),
    []
  );

  const [selectedBranchId, setSelectedBranchId] = useState<string>('futsal');
  const [selectedCategory, setSelectedCategory] = useState<CategoryGender>('putra');
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [showAddMatch, setShowAddMatch] = useState(false);

  // Match Timer state
  const [timerSeconds, setTimerSeconds] = useState(600);
  const [timerRunning, setTimerRunning] = useState(false);

  // Manual match creation state
  const [manualRound, setManualRound] = useState('Penyisihan');
  const [manualAId, setManualAId] = useState('');
  const [manualBId, setManualBId] = useState('');
  const [manualCourt, setManualCourt] = useState('Lapangan Utama');

  const branch = getBranchById(selectedBranchId) ?? matchBranches[0];

  useEffect(() => {
    if (!branch.categories.includes(selectedCategory)) {
      setSelectedCategory(branch.categories[0]);
    }
  }, [branch, selectedCategory]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const madrasahMap = useMemo(
    () => new Map(db.madrasahs.map((m) => [m.id, m])),
    [db.madrasahs]
  );

  const eligibleParticipants = useMemo(
    () =>
      db.participants.filter(
        (p) =>
          p.branchId === branch.id &&
          p.category === selectedCategory &&
          p.status !== 'diskualifikasi'
      ),
    [db.participants, branch.id, selectedCategory]
  );

  const participantMap = useMemo(
    () => new Map(eligibleParticipants.map((p) => [p.id, p])),
    [eligibleParticipants]
  );

  const branchMatches = useMemo(
    () =>
      db.matches
        .filter((m) => m.branchId === branch.id && m.category === selectedCategory)
        .sort((a, b) => a.roundOrder - b.roundOrder || a.matchNumber - b.matchNumber),
    [db.matches, branch.id, selectedCategory]
  );

  const activeMatch = useMemo(
    () => branchMatches.find((m) => m.id === activeMatchId) ?? branchMatches[0] ?? null,
    [branchMatches, activeMatchId]
  );

  const chessStandings = useMemo(
    () =>
      branch.scoringMode === 'swiss_chess'
        ? computeChessStandings(
            db.participants,
            madrasahMap,
            db.matches,
            branch.id,
            selectedCategory
          )
        : [],
    [branch.scoringMode, branch.id, selectedCategory, db.participants, db.matches, madrasahMap]
  );

  const winners = useMemo(
    () =>
      computeBranchCategoryWinners(
        branch,
        selectedCategory,
        db.participants,
        db.madrasahs,
        db.scores,
        db.matches
      ),
    [branch, selectedCategory, db.participants, db.madrasahs, db.scores, db.matches]
  );

  function getParticipantLabel(pid: string | null) {
    if (!pid) return 'Menunggu Pemenang';
    const p = participantMap.get(pid);
    if (!p) return 'Peserta';
    const mi = madrasahMap.get(p.madrasahId)?.name;
    return branch.type === 'beregu' ? p.fullName : `${p.fullName} (${mi ?? ''})`;
  }

  function formatTimer(sec: number) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateMatch(matchId: string, updater: (m: MatchRecord) => MatchRecord) {
    const nextBranchMatches = branchMatches.map((m) => (m.id === matchId ? updater(m) : m));
    void onSaveMatches(branch.id, selectedCategory, nextBranchMatches);
  }

  function handleGenerateBracketOrSwiss() {
    if (eligibleParticipants.length < 2) return;

    if (branch.scoringMode === 'swiss_chess') {
      // Generate Babak 1 Swiss pairing
      const pool = [...eligibleParticipants];
      const generated: MatchRecord[] = [];
      for (let i = 0; i < pool.length - 1; i += 2) {
        generated.push({
          id: `m-${Date.now()}-${i}`,
          branchId: branch.id,
          category: selectedCategory,
          round: 'Babak 1',
          roundOrder: 1,
          matchNumber: Math.floor(i / 2) + 1,
          participantAId: pool[i].id,
          participantBId: pool[i + 1].id,
          scoreA: 0,
          scoreB: 0,
          setScores: [],
          penaltyA: 0,
          penaltyB: 0,
          foulsA: 0,
          foulsB: 0,
          yellowCardsA: 0,
          redCardsA: 0,
          yellowCardsB: 0,
          redCardsB: 0,
          winnerId: null,
          isDraw: false,
          isWO: false,
          status: 'terjadwal',
          court: `Meja ${Math.floor(i / 2) + 1}`,
        });
      }
      void onSaveMatches(branch.id, selectedCategory, generated);
      setActiveMatchId(generated[0]?.id ?? null);
      return;
    }

    // Knockout bracket generator (4 or 8 slots)
    const shuffled = [...eligibleParticipants].sort(() => Math.random() - 0.5);
    const generated: MatchRecord[] = [];

    if (shuffled.length <= 4) {
      // Semifinal 1 & 2 -> Final
      const sf1: MatchRecord = {
        id: `m-${Date.now()}-sf1`,
        branchId: branch.id,
        category: selectedCategory,
        round: 'Semifinal',
        roundOrder: 3,
        matchNumber: 1,
        participantAId: shuffled[0]?.id ?? null,
        participantBId: shuffled[1]?.id ?? null,
        scoreA: 0,
        scoreB: 0,
        setScores: branch.id === 'bulutangkis' || branch.id === 'tenis_meja' || branch.id === 'voly_mini' ? [{ a: 0, b: 0 }] : [],
        penaltyA: 0,
        penaltyB: 0,
        foulsA: 0,
        foulsB: 0,
        yellowCardsA: 0,
        redCardsA: 0,
        yellowCardsB: 0,
        redCardsB: 0,
        winnerId: null,
        isDraw: false,
        isWO: false,
        status: 'terjadwal',
        court: `${branch.venue} 1`,
      };
      const sf2: MatchRecord = {
        ...sf1,
        id: `m-${Date.now()}-sf2`,
        matchNumber: 2,
        participantAId: shuffled[2]?.id ?? null,
        participantBId: shuffled[3]?.id ?? null,
        court: `${branch.venue} 2`,
      };
      const finalMatch: MatchRecord = {
        ...sf1,
        id: `m-${Date.now()}-fin`,
        round: 'Final',
        roundOrder: 4,
        matchNumber: 3,
        participantAId: null,
        participantBId: null,
        court: `${branch.venue} Utama`,
      };
      generated.push(sf1, sf2, finalMatch);
    } else {
      // Perempat Final (4 matches) -> Semifinal (2) -> Final (1)
      let matchNo = 1;
      for (let i = 0; i < 4; i++) {
        generated.push({
          id: `m-${Date.now()}-qf${i}`,
          branchId: branch.id,
          category: selectedCategory,
          round: 'Perempat Final',
          roundOrder: 2,
          matchNumber: matchNo++,
          participantAId: shuffled[i * 2]?.id ?? null,
          participantBId: shuffled[i * 2 + 1]?.id ?? null,
          scoreA: 0,
          scoreB: 0,
          setScores: branch.id === 'bulutangkis' || branch.id === 'tenis_meja' || branch.id === 'voly_mini' ? [{ a: 0, b: 0 }] : [],
          penaltyA: 0,
          penaltyB: 0,
          foulsA: 0,
          foulsB: 0,
          yellowCardsA: 0,
          redCardsA: 0,
          yellowCardsB: 0,
          redCardsB: 0,
          winnerId: null,
          isDraw: false,
          isWO: false,
          status: 'terjadwal',
          court: `${branch.venue} ${(i % 2) + 1}`,
        });
      }
      for (let i = 0; i < 2; i++) {
        generated.push({
          id: `m-${Date.now()}-sf${i}`,
          branchId: branch.id,
          category: selectedCategory,
          round: 'Semifinal',
          roundOrder: 3,
          matchNumber: matchNo++,
          participantAId: null,
          participantBId: null,
          scoreA: 0,
          scoreB: 0,
          setScores: branch.id === 'bulutangkis' || branch.id === 'tenis_meja' || branch.id === 'voly_mini' ? [{ a: 0, b: 0 }] : [],
          penaltyA: 0,
          penaltyB: 0,
          foulsA: 0,
          foulsB: 0,
          yellowCardsA: 0,
          redCardsA: 0,
          yellowCardsB: 0,
          redCardsB: 0,
          winnerId: null,
          isDraw: false,
          isWO: false,
          status: 'terjadwal',
          court: `${branch.venue} ${(i % 2) + 1}`,
        });
      }
      generated.push({
        id: `m-${Date.now()}-final`,
        branchId: branch.id,
        category: selectedCategory,
        round: 'Final',
        roundOrder: 4,
        matchNumber: matchNo,
        participantAId: null,
        participantBId: null,
        scoreA: 0,
        scoreB: 0,
        setScores: branch.id === 'bulutangkis' || branch.id === 'tenis_meja' || branch.id === 'voly_mini' ? [{ a: 0, b: 0 }] : [],
        penaltyA: 0,
        penaltyB: 0,
        foulsA: 0,
        foulsB: 0,
        yellowCardsA: 0,
        redCardsA: 0,
        yellowCardsB: 0,
        redCardsB: 0,
        winnerId: null,
        isDraw: false,
        isWO: false,
        status: 'terjadwal',
        court: `${branch.venue} Utama`,
      });
    }

    void onSaveMatches(branch.id, selectedCategory, generated);
    setActiveMatchId(generated[0]?.id ?? null);
  }

  function handleGenerateNextSwissRound() {
    if (chessStandings.length < 2) return;
    const maxRound = branchMatches.reduce((acc, m) => Math.max(acc, m.roundOrder), 0);
    if (maxRound >= 7) return;
    const nextRoundNum = maxRound + 1;

    const generated: MatchRecord[] = [];
    for (let i = 0; i < chessStandings.length - 1; i += 2) {
      generated.push({
        id: `m-${Date.now()}-r${nextRoundNum}-${i}`,
        branchId: branch.id,
        category: selectedCategory,
        round: `Babak ${nextRoundNum}`,
        roundOrder: nextRoundNum,
        matchNumber: branchMatches.length + Math.floor(i / 2) + 1,
        participantAId: chessStandings[i].participant.id,
        participantBId: chessStandings[i + 1].participant.id,
        scoreA: 0,
        scoreB: 0,
        setScores: [],
        penaltyA: 0,
        penaltyB: 0,
        foulsA: 0,
        foulsB: 0,
        yellowCardsA: 0,
        redCardsA: 0,
        yellowCardsB: 0,
        redCardsB: 0,
        winnerId: null,
        isDraw: false,
        isWO: false,
        status: 'terjadwal',
        court: `Meja ${Math.floor(i / 2) + 1}`,
      });
    }
    void onSaveMatches(branch.id, selectedCategory, [...branchMatches, ...generated]);
    setActiveMatchId(generated[0]?.id ?? null);
  }

  function handleFinishMatch(match: MatchRecord, explicitWinnerId?: string | null, isDraw = false) {
    let winnerId: string | null = explicitWinnerId ?? null;
    if (!isDraw && !winnerId) {
      const totalA = match.scoreA + (match.penaltyA > 0 || match.penaltyB > 0 ? match.penaltyA * 0.01 : 0);
      const totalB = match.scoreB + (match.penaltyA > 0 || match.penaltyB > 0 ? match.penaltyB * 0.01 : 0);
      if (totalA > totalB) winnerId = match.participantAId;
      else if (totalB > totalA) winnerId = match.participantBId;
    }

    let nextMatches = branchMatches.map((m) =>
      m.id === match.id
        ? {
            ...m,
            status: 'selesai' as const,
            winnerId,
            isDraw,
          }
        : m
    );

    // Advance winner automatically to next knockout slot if applicable
    if (winnerId && branch.scoringMode === 'bracket_knockout') {
      const currentRoundMatches = nextMatches
        .filter((m) => m.roundOrder === match.roundOrder)
        .sort((a, b) => a.matchNumber - b.matchNumber);

      const idxInRound = currentRoundMatches.findIndex((m) => m.id === match.id);
      const nextRoundMatches = nextMatches
        .filter((m) => m.roundOrder === match.roundOrder + 1)
        .sort((a, b) => a.matchNumber - b.matchNumber);

      if (idxInRound >= 0 && nextRoundMatches.length > 0) {
        const targetMatch = nextRoundMatches[Math.floor(idxInRound / 2)];
        if (targetMatch) {
          const isSlotA = idxInRound % 2 === 0;
          nextMatches = nextMatches.map((m) =>
            m.id === targetMatch.id
              ? {
                  ...m,
                  participantAId: isSlotA ? winnerId : m.participantAId,
                  participantBId: !isSlotA ? winnerId : m.participantBId,
                }
              : m
          );
        }
      }
    }

    void onSaveMatches(branch.id, selectedCategory, nextMatches);
  }

  function handleAddManualMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!manualAId || !manualBId || manualAId === manualBId) return;
    const roundOrderMap: Record<string, number> = {
      Penyisihan: 1,
      'Perempat Final': 2,
      Semifinal: 3,
      Final: 4,
      'Perebutan Juara 3': 4,
      'Babak 1': 1,
      'Babak 2': 2,
      'Babak 3': 3,
      'Babak 4': 4,
      'Babak 5': 5,
      'Babak 6': 6,
      'Babak 7': 7,
    };
    const created: MatchRecord = {
      id: `m-${Date.now()}`,
      branchId: branch.id,
      category: selectedCategory,
      round: manualRound,
      roundOrder: roundOrderMap[manualRound] ?? 1,
      matchNumber: branchMatches.length + 1,
      participantAId: manualAId,
      participantBId: manualBId,
      scoreA: 0,
      scoreB: 0,
      setScores:
        branch.id === 'bulutangkis' || branch.id === 'tenis_meja' || branch.id === 'voly_mini'
          ? [{ a: 0, b: 0 }]
          : [],
      penaltyA: 0,
      penaltyB: 0,
      foulsA: 0,
      foulsB: 0,
      yellowCardsA: 0,
      redCardsA: 0,
      yellowCardsB: 0,
      redCardsB: 0,
      winnerId: null,
      isDraw: false,
      isWO: false,
      status: 'terjadwal',
      court: manualCourt,
    };
    void onSaveMatches(branch.id, selectedCategory, [...branchMatches, created]);
    setActiveMatchId(created.id);
    setShowAddMatch(false);
  }

  function handleDeleteMatch(matchId: string) {
    void onSaveMatches(
      branch.id,
      selectedCategory,
      branchMatches.filter((m) => m.id !== matchId)
    );
    if (activeMatchId === matchId) setActiveMatchId(null);
  }

  function updateSetScore(match: MatchRecord, setIndex: number, side: 'a' | 'b', delta: number) {
    const sets = [...match.setScores];
    if (!sets[setIndex]) sets[setIndex] = { a: 0, b: 0 };
    sets[setIndex] = {
      ...sets[setIndex],
      [side]: Math.max(0, sets[setIndex][side] + delta),
    };

    // Count won sets automatically
    const targetPts = branch.id === 'bulutangkis' ? 21 : branch.id === 'tenis_meja' ? 11 : 25;
    const maxCap = branch.id === 'bulutangkis' ? 30 : branch.id === 'tenis_meja' ? 20 : 35;

    let setsA = 0;
    let setsB = 0;
    for (const s of sets) {
      if ((s.a >= targetPts && s.a - s.b >= 2) || s.a === maxCap) setsA += 1;
      else if ((s.b >= targetPts && s.b - s.a >= 2) || s.b === maxCap) setsB += 1;
    }

    updateMatch(match.id, (prev) => ({
      ...prev,
      setScores: sets,
      scoreA: setsA,
      scoreB: setsB,
      status: prev.status === 'terjadwal' ? 'berlangsung' : prev.status,
    }));
  }

  const isSetSport =
    branch.id === 'bulutangkis' || branch.id === 'tenis_meja' || branch.id === 'voly_mini';

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Skor Saat Pertandingan &amp; Bagan Turnamen
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Papan skor real-time untuk Futsal, Voly Ball Mini, Bulutangkis, Tenis Meja (Sistem
              Gugur + Juara 3 Bersama), dan Catur (Sistem Swiss 7 Babak).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setManualAId(eligibleParticipants[0]?.id ?? '');
                setManualBId(eligibleParticipants[1]?.id ?? '');
                setShowAddMatch(true);
              }}
              className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah Partai Manual
            </button>
            <button
              type="button"
              onClick={handleGenerateBracketOrSwiss}
              disabled={eligibleParticipants.length < 2}
              className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Swords className="w-3.5 h-3.5" />{' '}
              {branch.scoringMode === 'swiss_chess'
                ? 'Buat Pairing Babak 1 Swiss'
                : 'Buat Bagan Sistem Gugur'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-8 flex flex-wrap gap-1.5">
            {matchBranches.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setSelectedBranchId(b.id);
                  setActiveMatchId(null);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  selectedBranchId === b.id
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {b.shortName}
              </button>
            ))}
          </div>

          <div className="md:col-span-4 flex justify-end">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {branch.categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat);
                    setActiveMatchId(null);
                  }}
                  className={`px-4 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <strong>Aturan Juknis:</strong> {branch.rulesSummary}
          </div>
          <span className="font-mono-num text-slate-500 whitespace-nowrap shrink-0">
            {eligibleParticipants.length} peserta/regu terdaftar
          </span>
        </div>
      </section>

      {/* Live Match Scorer + Match Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Match List */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Daftar Partai Pertandingan</h3>
            {branch.scoringMode === 'swiss_chess' && branchMatches.length > 0 && (
              <button
                type="button"
                onClick={handleGenerateNextSwissRound}
                className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
              >
                + Pairing Babak Berikutnya
              </button>
            )}
          </div>

          {branchMatches.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Belum ada jadwal pertandingan. Klik “Buat Bagan Sistem Gugur” atau tambah partai
              manual.
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {branchMatches.map((m) => {
                const isSelected = activeMatch?.id === m.id;
                const pA = m.participantAId ? participantMap.get(m.participantAId) : null;
                const pB = m.participantBId ? participantMap.get(m.participantBId) : null;
                return (
                  <div
                    key={m.id}
                    onClick={() => setActiveMatchId(m.id)}
                    className={`p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/70 border-emerald-600'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
                      <span>
                        Partai #{m.matchNumber} · <strong className="text-slate-700">{m.round}</strong>{' '}
                        · {m.court}
                      </span>
                      <span
                        className={`font-semibold ${
                          m.status === 'selesai'
                            ? 'text-emerald-700'
                            : m.status === 'berlangsung'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {m.status === 'selesai'
                          ? 'Selesai'
                          : m.status === 'berlangsung'
                          ? 'Berlangsung'
                          : 'Terjadwal'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div
                          className={`truncate ${
                            m.winnerId && m.winnerId === m.participantAId
                              ? 'font-bold text-emerald-800'
                              : 'font-medium text-slate-900'
                          }`}
                        >
                          {pA ? `${pA.fullName}` : 'Menunggu Pemenang'}
                        </div>
                        <div
                          className={`truncate ${
                            m.winnerId && m.winnerId === m.participantBId
                              ? 'font-bold text-emerald-800'
                              : 'font-medium text-slate-900'
                          }`}
                        >
                          {pB ? `${pB.fullName}` : 'Menunggu Pemenang'}
                        </div>
                      </div>
                      <div className="text-right font-mono-num font-bold text-sm text-slate-900 shrink-0">
                        <div>{m.scoreA}</div>
                        <div>{m.scoreB}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Active Scoreboard */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {!activeMatch ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Pilih partai pertandingan di sebelah kiri untuk mencatat skor langsung.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {branch.name} · {selectedCategory === 'putra' ? 'Putra' : 'Putri'} ·{' '}
                    {activeMatch.round}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    Papan Skor Pertandingan #{activeMatch.matchNumber}
                  </h3>
                </div>

                {/* Match Clock */}
                <div className="flex items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-lg">
                  <span className="font-mono-num text-base font-bold tracking-wider">
                    {formatTimer(timerSeconds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTimerRunning((r) => !r)}
                    className="p-1 hover:bg-slate-800 rounded cursor-pointer"
                    title={timerRunning ? 'Jeda' : 'Mulai'}
                  >
                    {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerSeconds(branch.id === 'catur' ? 2400 : branch.id === 'futsal' ? 600 : 0);
                    }}
                    className="p-1 hover:bg-slate-800 rounded cursor-pointer"
                    title="Reset Timer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMatch(activeMatch.id)}
                    className="p-1 hover:bg-red-900/60 text-red-300 rounded cursor-pointer"
                    title="Hapus Partai"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scoreboard Faces */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Side A */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {branch.id === 'catur' ? 'Pemain Putih' : 'Peserta / Tim A'}
                  </div>
                  <div className="text-sm font-bold text-slate-900 min-h-[40px]">
                    {getParticipantLabel(activeMatch.participantAId)}
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-4xl font-bold font-mono-num text-slate-900">
                      {activeMatch.scoreA}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateMatch(activeMatch.id, (m) => ({
                            ...m,
                            scoreA: Math.max(0, m.scoreA - 1),
                            status: 'berlangsung',
                          }))
                        }
                        className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateMatch(activeMatch.id, (m) => ({
                            ...m,
                            scoreA: m.scoreA + 1,
                            status: 'berlangsung',
                          }))
                        }
                        className="w-11 h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                      >
                        +1
                      </button>
                    </div>
                  </div>

                  {branch.id === 'futsal' && (
                    <div className="pt-2 border-t border-slate-200 grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">Penalti</span>
                        <input
                          type="number"
                          min={0}
                          value={activeMatch.penaltyA}
                          onChange={(e) =>
                            updateMatch(activeMatch.id, (m) => ({
                              ...m,
                              penaltyA: Number(e.target.value || 0),
                            }))
                          }
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Fouls (Maks 3)</span>
                        <input
                          type="number"
                          min={0}
                          value={activeMatch.foulsA}
                          onChange={(e) =>
                            updateMatch(activeMatch.id, (m) => ({
                              ...m,
                              foulsA: Number(e.target.value || 0),
                            }))
                          }
                          className={`w-full px-2 py-1 border rounded font-mono-num ${
                            activeMatch.foulsA >= 4
                              ? 'border-red-400 bg-red-50 text-red-700'
                              : 'border-slate-300 bg-white'
                          }`}
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">K. Kuning / Merah</span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min={0}
                            title="Kartu Kuning (Rp 20.000)"
                            value={activeMatch.yellowCardsA}
                            onChange={(e) =>
                              updateMatch(activeMatch.id, (m) => ({
                                ...m,
                                yellowCardsA: Number(e.target.value || 0),
                              }))
                            }
                            className="w-1/2 px-1.5 py-1 border border-amber-300 bg-amber-50 rounded font-mono-num text-center"
                          />
                          <input
                            type="number"
                            min={0}
                            title="Kartu Merah (Rp 50.000)"
                            value={activeMatch.redCardsA}
                            onChange={(e) =>
                              updateMatch(activeMatch.id, (m) => ({
                                ...m,
                                redCardsA: Number(e.target.value || 0),
                              }))
                            }
                            className="w-1/2 px-1.5 py-1 border border-red-300 bg-red-50 rounded font-mono-num text-center"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Side B */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {branch.id === 'catur' ? 'Pemain Hitam' : 'Peserta / Tim B'}
                  </div>
                  <div className="text-sm font-bold text-slate-900 min-h-[40px]">
                    {getParticipantLabel(activeMatch.participantBId)}
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-4xl font-bold font-mono-num text-slate-900">
                      {activeMatch.scoreB}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateMatch(activeMatch.id, (m) => ({
                            ...m,
                            scoreB: Math.max(0, m.scoreB - 1),
                            status: 'berlangsung',
                          }))
                        }
                        className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateMatch(activeMatch.id, (m) => ({
                            ...m,
                            scoreB: m.scoreB + 1,
                            status: 'berlangsung',
                          }))
                        }
                        className="w-11 h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                      >
                        +1
                      </button>
                    </div>
                  </div>

                  {branch.id === 'futsal' && (
                    <div className="pt-2 border-t border-slate-200 grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">Penalti</span>
                        <input
                          type="number"
                          min={0}
                          value={activeMatch.penaltyB}
                          onChange={(e) =>
                            updateMatch(activeMatch.id, (m) => ({
                              ...m,
                              penaltyB: Number(e.target.value || 0),
                            }))
                          }
                          className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">Fouls (Maks 3)</span>
                        <input
                          type="number"
                          min={0}
                          value={activeMatch.foulsB}
                          onChange={(e) =>
                            updateMatch(activeMatch.id, (m) => ({
                              ...m,
                              foulsB: Number(e.target.value || 0),
                            }))
                          }
                          className={`w-full px-2 py-1 border rounded font-mono-num ${
                            activeMatch.foulsB >= 4
                              ? 'border-red-400 bg-red-50 text-red-700'
                              : 'border-slate-300 bg-white'
                          }`}
                        />
                      </div>
                      <div>
                        <span className="text-slate-500 block">K. Kuning / Merah</span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min={0}
                            title="Kartu Kuning (Rp 20.000)"
                            value={activeMatch.yellowCardsB}
                            onChange={(e) =>
                              updateMatch(activeMatch.id, (m) => ({
                                ...m,
                                yellowCardsB: Number(e.target.value || 0),
                              }))
                            }
                            className="w-1/2 px-1.5 py-1 border border-amber-300 bg-amber-50 rounded font-mono-num text-center"
                          />
                          <input
                            type="number"
                            min={0}
                            title="Kartu Merah (Rp 50.000)"
                            value={activeMatch.redCardsB}
                            onChange={(e) =>
                              updateMatch(activeMatch.id, (m) => ({
                                ...m,
                                redCardsB: Number(e.target.value || 0),
                              }))
                            }
                            className="w-1/2 px-1.5 py-1 border border-red-300 bg-red-50 rounded font-mono-num text-center"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Set / Game Scoring for Bulutangkis, Tenis Meja, Voly */}
              {isSetSport && (
                <div className="border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Skor Per Set / Game (Rally Point)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateMatch(activeMatch.id, (m) => ({
                          ...m,
                          setScores: [...m.setScores, { a: 0, b: 0 }],
                        }))
                      }
                      className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      + Tambah Set
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {activeMatch.setScores.map((s, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs"
                      >
                        <div className="font-semibold text-slate-600 text-center">
                          Set / Game {idx + 1}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => updateSetScore(activeMatch, idx, 'a', -1)}
                              className="w-6 h-7 bg-white border border-slate-300 rounded font-bold cursor-pointer"
                            >
                              -
                            </button>
                            <span className="w-8 text-center font-mono-num font-bold text-sm">
                              {s.a}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateSetScore(activeMatch, idx, 'a', 1)}
                              className="w-6 h-7 bg-emerald-700 text-white rounded font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <span className="text-slate-400">:</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => updateSetScore(activeMatch, idx, 'b', -1)}
                              className="w-6 h-7 bg-white border border-slate-300 rounded font-bold cursor-pointer"
                            >
                              -
                            </button>
                            <span className="w-8 text-center font-mono-num font-bold text-sm">
                              {s.b}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateSetScore(activeMatch, idx, 'b', 1)}
                              className="w-6 h-7 bg-emerald-700 text-white rounded font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Futsal Fine Summary */}
              {branch.id === 'futsal' && (
                <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap justify-between gap-2">
                  <span>
                    Denda Tim A:{' '}
                    <strong className="font-mono-num text-slate-900">
                      Rp{' '}
                      {(
                        activeMatch.yellowCardsA * 20000 +
                        activeMatch.redCardsA * 50000
                      ).toLocaleString('id-ID')}
                    </strong>
                  </span>
                  <span>
                    Denda Tim B:{' '}
                    <strong className="font-mono-num text-slate-900">
                      Rp{' '}
                      {(
                        activeMatch.yellowCardsB * 20000 +
                        activeMatch.redCardsB * 50000
                      ).toLocaleString('id-ID')}
                    </strong>
                  </span>
                </div>
              )}

              {/* Action Finish Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleFinishMatch(activeMatch, activeMatch.participantAId, false)
                    }
                    className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Menangkan Sisi A
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleFinishMatch(activeMatch, activeMatch.participantBId, false)
                    }
                    className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Menangkan Sisi B
                  </button>
                  {branch.scoringMode === 'swiss_chess' && (
                    <button
                      type="button"
                      onClick={() => handleFinishMatch(activeMatch, null, true)}
                      className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                    >
                      Seri / Remis (½ - ½)
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleFinishMatch(activeMatch)}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Selesaikan &amp; Kunci Hasil
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Swiss Chess Standings OR Knockout Winners */}
      {branch.scoringMode === 'swiss_chess' && chessStandings.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900">
              Klasemen Catur Cepat Sistem Swiss ({selectedCategory === 'putra' ? 'Putra' : 'Putri'})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 px-3">Nama Atlet</th>
                  <th className="py-2 px-3">Lembaga MI</th>
                  <th className="py-2 px-2 text-right">Main</th>
                  <th className="py-2 px-2 text-right">M</th>
                  <th className="py-2 px-2 text-right">S</th>
                  <th className="py-2 px-2 text-right">K</th>
                  <th className="py-2 px-2 text-right">Buchholz</th>
                  <th className="py-2 pl-3 text-right">Poin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {chessStandings.map((row, idx) => (
                  <tr key={row.participant.id}>
                    <td className="py-2 pr-3 font-mono-num font-bold text-slate-700">#{idx + 1}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">
                      {row.participant.fullName}
                    </td>
                    <td className="py-2 px-3 text-xs text-slate-600">{row.madrasahName}</td>
                    <td className="py-2 px-2 text-right font-mono-num">{row.played}</td>
                    <td className="py-2 px-2 text-right font-mono-num">{row.wins}</td>
                    <td className="py-2 px-2 text-right font-mono-num">{row.draws}</td>
                    <td className="py-2 px-2 text-right font-mono-num">{row.losses}</td>
                    <td className="py-2 px-2 text-right font-mono-num">{row.buchholz}</td>
                    <td className="py-2 pl-3 text-right font-mono-num font-bold text-emerald-700">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {winners.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Award className="w-5 h-5 text-emerald-700" />
            <h3 className="text-base font-bold text-slate-900">
              Pemenang Otomatis — {branch.name} ({selectedCategory === 'putra' ? 'Putra' : 'Putri'})
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {winners.map((w) => (
              <div
                key={w.participant.id}
                className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70"
              >
                <div className="text-xs font-bold text-emerald-800">{w.rankLabel}</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                  {w.participant.fullName}
                </div>
                <div className="text-xs text-slate-600 truncate">{w.madrasahName}</div>
                <div className="text-[11px] font-mono-num text-slate-500 mt-1">
                  {w.scoreDisplay}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Modal Tambah Partai Manual */}
      {showAddMatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Tambah Partai Pertandingan</h3>
            <form onSubmit={handleAddManualMatch} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Babak</label>
                <select
                  value={manualRound}
                  onChange={(e) => setManualRound(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="Penyisihan">Penyisihan</option>
                  <option value="Perempat Final">Perempat Final</option>
                  <option value="Semifinal">Semifinal</option>
                  <option value="Final">Final</option>
                  <option value="Perebutan Juara 3">Perebutan Juara 3</option>
                  {[1, 2, 3, 4, 5, 6, 7].map((r) => (
                    <option key={r} value={`Babak ${r}`}>
                      Babak {r} (Swiss)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Peserta / Tim A</label>
                <select
                  value={manualAId}
                  onChange={(e) => setManualAId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {eligibleParticipants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({madrasahMap.get(p.madrasahId)?.name})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Peserta / Tim B</label>
                <select
                  value={manualBId}
                  onChange={(e) => setManualBId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {eligibleParticipants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({madrasahMap.get(p.madrasahId)?.name})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Lapangan / Meja</label>
                <input
                  type="text"
                  value={manualCourt}
                  onChange={(e) => setManualCourt(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddMatch(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-700 text-white rounded-lg font-medium cursor-pointer"
                >
                  Simpan Partai
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
