import { useMemo, useState } from 'react';
import { Award, Printer, RotateCcw } from 'lucide-react';
import { COMPETITION_BRANCHES, getBranchById } from '../data/juknis.ts';
import type { CategoryGender, CriteriaScoreEntry, FieldType, PorseniDatabase } from '../types.ts';
import {
  computeBestAttempt,
  computeBranchCategoryWinners,
  computeCriteriaTotals,
} from '../utils/scoring.ts';

interface JudgingViewProps {
  db: PorseniDatabase;
  allowedField: 'all' | FieldType;
  onSaveScores: (
    branchId: string,
    category: CategoryGender,
    payload: { scoresPatch?: Record<string, CriteriaScoreEntry>; resetBranch?: boolean }
  ) => Promise<void>;
}

export default function JudgingView({ db, allowedField, onSaveScores }: JudgingViewProps) {
  const judgingBranches = useMemo(
    () =>
      COMPETITION_BRANCHES.filter(
        (b) =>
          (allowedField === 'all' || b.field === allowedField) &&
          (b.scoringMode === 'criteria_2_jury' ||
            b.scoringMode === 'time_asc' ||
            b.scoringMode === 'distance_desc')
      ),
    [allowedField]
  );

  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    allowedField === 'olahraga' ? 'lari' : 'mtq'
  );
  const [selectedCategory, setSelectedCategory] = useState<CategoryGender>('putra');
  const [printSheetMode, setPrintSheetMode] = useState<'none' | 'filled' | 'blank'>('none');

  const branch =
    judgingBranches.find((b) => b.id === selectedBranchId) ?? judgingBranches[0];

  const madrasahMap = useMemo(
    () => new Map(db.madrasahs.map((m) => [m.id, m])),
    [db.madrasahs]
  );

  const participants = useMemo(
    () =>
      db.participants
        .filter(
          (p) =>
            p.branchId === branch.id &&
            p.category === selectedCategory &&
            p.status !== 'diskualifikasi'
        )
        .sort((a, b) => (a.drawNumber ?? 999) - (b.drawNumber ?? 999)),
    [db.participants, branch.id, selectedCategory]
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

  const winnerByParticipantId = useMemo(
    () => new Map(winners.map((w) => [w.participant.id, w])),
    [winners]
  );

  function getOrInitScore(participantId: string): CriteriaScoreEntry {
    return (
      db.scores[participantId] ?? {
        participantId,
        branchId: branch.id,
        category: selectedCategory,
        jury1: {},
        jury2: {},
        attempts: [0, 0, 0, 0, 0, 0],
      }
    );
  }

  function updateScore(participantId: string, updater: (prev: CriteriaScoreEntry) => CriteriaScoreEntry) {
    const current = getOrInitScore(participantId);
    const updated = updater(current);
    void onSaveScores(branch.id, selectedCategory, {
      scoresPatch: { [participantId]: updated },
    });
  }

  function handleCriterionChange(
    participantId: string,
    jury: 'jury1' | 'jury2',
    criterionId: string,
    rawVal: string
  ) {
    const val = rawVal === '' ? 0 : Math.max(0, Number(rawVal));
    updateScore(participantId, (prev) => ({
      ...prev,
      [jury]: {
        ...prev[jury],
        [criterionId]: val,
      },
    }));
  }

  function handleAttemptChange(participantId: string, idx: number, rawVal: string) {
    const val = rawVal === '' ? 0 : Math.max(0, Number(rawVal));
    updateScore(participantId, (prev) => {
      const attempts = [...(prev.attempts ?? [0, 0, 0, 0, 0, 0])];
      while (attempts.length < 6) attempts.push(0);
      attempts[idx] = val;
      return { ...prev, attempts };
    });
  }

  function handleClearBranchScores() {
    void onSaveScores(branch.id, selectedCategory, { resetBranch: true });
  }

  // Format Penilaian 2 Juri Print View (persis struktur 1._MTQ_b1d2eda2.pdf)
  if (printSheetMode !== 'none' && branch.scoringMode === 'criteria_2_jury') {
    const isBlank = printSheetMode === 'blank';
    const rowsToPrint = isBlank
      ? Array.from({ length: Math.max(20, participants.length) }, (_, idx) => ({
          no: String(idx + 1).padStart(2, '0'),
          participant: participants[idx],
        }))
      : participants.map((p, idx) => ({
          no: p.drawNumber ? String(p.drawNumber).padStart(2, '0') : String(idx + 1).padStart(2, '0'),
          participant: p,
        }));

    return (
      <div className="space-y-4">
        <div className="no-print flex items-center justify-between bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-sm font-medium text-slate-700">
            Format Penilaian Resmi (2 Juri) — {branch.name} (
            {selectedCategory === 'putra' ? 'PUTRA' : 'PUTRI'})
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Cetak / Simpan PDF
            </button>
            <button
              type="button"
              onClick={() => setPrintSheetMode('none')}
              className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg cursor-pointer"
            >
              Kembali
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-6 rounded-xl print:border-0 print:p-0">
          <div className="flex items-center justify-between mb-4">
            <div className="text-center flex-1">
              <div className="text-sm font-bold uppercase text-slate-900">
                REKAPITULASI NILAI PORSENI MI
              </div>
              <div className="text-sm font-bold uppercase text-slate-900">
                KECAMATAN SUKOSEWU TAHUN 2027
              </div>
            </div>
            <div className="border-2 border-slate-900 bg-emerald-600 text-white font-bold px-6 py-1.5 text-sm uppercase">
              {selectedCategory}
            </div>
          </div>

          <div className="text-xs font-bold mb-2">
            CABANG LOMBA : <span className="uppercase">{branch.name}</span>
          </div>

          <table className="w-full border-collapse border-2 border-slate-900 text-[11px]">
            <thead>
              <tr>
                <th
                  rowSpan={2}
                  className="border border-slate-900 px-1.5 py-2 text-center bg-white w-14"
                >
                  NO PESERTA
                </th>
                {!isBlank && (
                  <th
                    rowSpan={2}
                    className="border border-slate-900 px-2 py-2 text-left bg-white min-w-[140px]"
                  >
                    NAMA &amp; ASAL MI
                  </th>
                )}
                <th
                  colSpan={branch.criteria.length}
                  className="border border-slate-900 px-1 py-1 text-center text-white font-bold"
                  style={{ backgroundColor: '#7C2D12' }}
                >
                  JURI I
                </th>
                <th
                  colSpan={branch.criteria.length}
                  className="border border-slate-900 px-1 py-1 text-center text-slate-900 font-bold"
                  style={{ backgroundColor: '#FEF08A' }}
                >
                  JURI II
                </th>
                <th
                  colSpan={branch.criteria.length}
                  className="border border-slate-900 px-1 py-1 text-center text-slate-900 font-bold"
                  style={{ backgroundColor: '#E2E8F0' }}
                >
                  JUMLAH
                </th>
                <th
                  rowSpan={2}
                  className="border border-slate-900 px-1.5 py-2 text-center font-bold w-16"
                  style={{ backgroundColor: '#CBD5E1' }}
                >
                  JUMLAH TOTAL
                </th>
                <th
                  rowSpan={2}
                  className="border border-slate-900 px-1.5 py-2 text-center text-white font-bold w-16"
                  style={{ backgroundColor: '#DC2626' }}
                >
                  JUARA KE
                </th>
              </tr>
              <tr>
                {branch.criteria.map((c) => (
                  <th
                    key={`j1-${c.id}`}
                    className="border border-slate-900 px-1 py-2 text-center text-white font-medium leading-tight"
                    style={{ backgroundColor: '#9A3412' }}
                  >
                    {c.label}
                  </th>
                ))}
                {branch.criteria.map((c) => (
                  <th
                    key={`j2-${c.id}`}
                    className="border border-slate-900 px-1 py-2 text-center text-slate-900 font-medium leading-tight"
                    style={{ backgroundColor: '#FEF9C3' }}
                  >
                    {c.label}
                  </th>
                ))}
                {branch.criteria.map((c) => (
                  <th
                    key={`sum-${c.id}`}
                    className="border border-slate-900 px-1 py-2 text-center text-slate-900 font-medium leading-tight"
                    style={{ backgroundColor: '#F1F5F9' }}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowsToPrint.map(({ no, participant }) => {
                const entry = participant ? db.scores[participant.id] : undefined;
                const totals = participant ? computeCriteriaTotals(branch, entry) : null;
                const win = participant ? winnerByParticipantId.get(participant.id) : undefined;
                return (
                  <tr key={no} className="h-7">
                    <td className="border border-slate-900 px-1.5 py-1 text-center font-mono-num font-semibold">
                      {no}
                    </td>
                    {!isBlank && (
                      <td className="border border-slate-900 px-2 py-1 text-left">
                        <div className="font-semibold text-slate-900">{participant?.fullName}</div>
                        <div className="text-[10px] text-slate-600">
                          {participant ? madrasahMap.get(participant.madrasahId)?.name : ''}
                        </div>
                      </td>
                    )}
                    {branch.criteria.map((c) => (
                      <td
                        key={`v1-${no}-${c.id}`}
                        className="border border-slate-900 px-1 py-1 text-center font-mono-num"
                      >
                        {isBlank ? '' : entry?.jury1?.[c.id] ?? ''}
                      </td>
                    ))}
                    {branch.criteria.map((c) => (
                      <td
                        key={`v2-${no}-${c.id}`}
                        className="border border-slate-900 px-1 py-1 text-center font-mono-num"
                      >
                        {isBlank ? '' : entry?.jury2?.[c.id] ?? ''}
                      </td>
                    ))}
                    {branch.criteria.map((c) => (
                      <td
                        key={`vs-${no}-${c.id}`}
                        className="border border-slate-900 px-1 py-1 text-center font-mono-num bg-slate-50"
                      >
                        {isBlank ? '' : totals?.aspectTotals[c.id] ?? 0}
                      </td>
                    ))}
                    <td className="border border-slate-900 px-1 py-1 text-center font-mono-num font-bold bg-slate-100">
                      {isBlank ? '' : totals?.grandTotal ?? 0}
                    </td>
                    <td className="border border-slate-900 px-1 py-1 text-center font-bold">
                      {isBlank ? '' : win?.rankLabel ?? ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mt-6 grid grid-cols-3 gap-8 text-xs">
            <div>
              <div>Mengetahui,</div>
              <div className="font-semibold">Juri I</div>
              <div className="h-14" />
              <div>( .................................... )</div>
            </div>
            <div>
              <div>&nbsp;</div>
              <div className="font-semibold">Juri II</div>
              <div className="h-14" />
              <div>( .................................... )</div>
            </div>
            <div>
              <div>Sukosewu, ............................ 2027</div>
              <div className="font-semibold">Koordinator Kegiatan</div>
              <div className="h-14" />
              <div>( .................................... )</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Branch & Category Picker */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Penilaian Saat Lomba (Sesuai Kriteria Juknis)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Menggunakan format penilaian 2 Juri per kategori lomba (Juri I + Juri II) dan
              pencatatan waktu/jarak untuk cabang atletik &amp; renang.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {branch.scoringMode === 'criteria_2_jury' && (
              <>
                <button
                  type="button"
                  onClick={() => setPrintSheetMode('blank')}
                  className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak Blangko Juri Kosong
                </button>
                <button
                  type="button"
                  onClick={() => setPrintSheetMode('filled')}
                  className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak Rekap Nilai (2 Juri)
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-2 items-end">
          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pilih Cabang Lomba
            </label>
            <select
              value={branch.id}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm font-medium bg-white"
            >
              {(allowedField === 'all' || allowedField === 'seni') && (
                <optgroup label="Cabang Seni (2 Juri — Juara I–III & Harapan I–III)">
                  {judgingBranches
                    .filter((b) => b.field === 'seni')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </optgroup>
              )}
              {(allowedField === 'all' || allowedField === 'olahraga') && (
                <optgroup label="Cabang Olahraga Terukur & Pencak Silat">
                  {judgingBranches
                    .filter((b) => b.field === 'olahraga')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kategori</label>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {branch.categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`flex-1 px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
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

          <div className="md:col-span-3 flex justify-end">
            <button
              type="button"
              onClick={handleClearBranchScores}
              className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-600 border border-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Nilai Cabang Ini
            </button>
          </div>
        </div>

        {/* Juknis Rule Summary */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <strong className="text-slate-900">Ketentuan Juknis:</strong> {branch.rulesSummary}
          </div>
          <div className="text-slate-500 whitespace-nowrap shrink-0">
            Lokasi: {branch.venue} · {branch.scheduleDate}
          </div>
        </div>
      </section>

      {/* Scoring Grid */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        {participants.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
            Belum ada peserta terdaftar untuk cabang {branch.name} kategori {selectedCategory}.
            Silakan daftarkan peserta melalui menu Pendaftaran Kolektif MI.
          </div>
        ) : branch.scoringMode === 'criteria_2_jury' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[980px]">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th rowSpan={2} className="py-2 pr-2 w-14">
                    Undian
                  </th>
                  <th rowSpan={2} className="py-2 px-2 min-w-[180px]">
                    Peserta &amp; Lembaga MI
                  </th>
                  <th
                    colSpan={branch.criteria.length}
                    className="py-1.5 px-2 text-center bg-amber-50 border-x border-slate-200 text-amber-900"
                  >
                    Penilaian Juri I
                  </th>
                  <th
                    colSpan={branch.criteria.length}
                    className="py-1.5 px-2 text-center bg-sky-50 border-r border-slate-200 text-sky-900"
                  >
                    Penilaian Juri II
                  </th>
                  {branch.id === 'pencak_silat' && (
                    <th rowSpan={2} className="py-2 px-2 text-center w-28">
                      Hukuman &amp; Waktu (dtk)
                    </th>
                  )}
                  <th rowSpan={2} className="py-2 px-2 text-right w-24">
                    Total Akhir
                  </th>
                  <th rowSpan={2} className="py-2 pl-2 text-right w-28">
                    Hasil Juara
                  </th>
                </tr>
                <tr className="border-b border-slate-200 text-[10px] font-medium text-slate-500">
                  {branch.criteria.map((c) => (
                    <th
                      key={`h1-${c.id}`}
                      className="py-1.5 px-1.5 text-center bg-amber-50/50 border-l border-slate-200"
                      title={c.label}
                    >
                      {c.label}
                    </th>
                  ))}
                  {branch.criteria.map((c) => (
                    <th
                      key={`h2-${c.id}`}
                      className="py-1.5 px-1.5 text-center bg-sky-50/50 border-l border-slate-200"
                      title={c.label}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {participants.map((p, idx) => {
                  const entry = getOrInitScore(p.id);
                  const totals = computeCriteriaTotals(branch, entry);
                  const win = winnerByParticipantId.get(p.id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 pr-2 font-mono-num font-bold text-slate-700">
                        {p.drawNumber ? String(p.drawNumber).padStart(2, '0') : idx + 1}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-semibold text-slate-900">{p.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {madrasahMap.get(p.madrasahId)?.name}
                        </div>
                      </td>
                      {branch.criteria.map((c) => (
                        <td
                          key={`in1-${p.id}-${c.id}`}
                          className="py-2 px-1 text-center border-l border-slate-100"
                        >
                          <input
                            type="number"
                            min={c.min}
                            max={c.max}
                            value={entry.jury1[c.id] ?? ''}
                            placeholder="0"
                            onChange={(e) =>
                              handleCriterionChange(p.id, 'jury1', c.id, e.target.value)
                            }
                            className="w-14 px-1.5 py-1.5 border border-slate-300 rounded text-center font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </td>
                      ))}
                      {branch.criteria.map((c) => (
                        <td
                          key={`in2-${p.id}-${c.id}`}
                          className="py-2 px-1 text-center border-l border-slate-100"
                        >
                          <input
                            type="number"
                            min={c.min}
                            max={c.max}
                            value={entry.jury2[c.id] ?? ''}
                            placeholder="0"
                            onChange={(e) =>
                              handleCriterionChange(p.id, 'jury2', c.id, e.target.value)
                            }
                            className="w-14 px-1.5 py-1.5 border border-slate-300 rounded text-center font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </td>
                      ))}
                      {branch.id === 'pencak_silat' && (
                        <td className="py-2 px-1.5 text-center border-l border-slate-100">
                          <div className="flex items-center justify-center gap-1">
                            <input
                              type="number"
                              min={0}
                              title="Pengurangan Nilai Hukuman"
                              placeholder="Huk"
                              value={entry.penaltyJury1 ?? ''}
                              onChange={(e) =>
                                updateScore(p.id, (prev) => ({
                                  ...prev,
                                  penaltyJury1: Number(e.target.value || 0),
                                }))
                              }
                              className="w-12 px-1 py-1 border border-red-200 rounded text-center font-mono-num text-red-700"
                            />
                            <input
                              type="number"
                              min={0}
                              title="Waktu Tampil (detik, target 180)"
                              placeholder="180s"
                              value={entry.performanceSeconds ?? ''}
                              onChange={(e) =>
                                updateScore(p.id, (prev) => ({
                                  ...prev,
                                  performanceSeconds: Number(e.target.value || 180),
                                }))
                              }
                              className="w-12 px-1 py-1 border border-slate-300 rounded text-center font-mono-num"
                            />
                          </div>
                        </td>
                      )}
                      <td className="py-2.5 px-2 text-right font-mono-num font-bold text-slate-900 text-sm">
                        {totals.grandTotal}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-semibold">
                        {win ? (
                          <span
                            className={
                              win.rank === 1
                                ? 'text-amber-700'
                                : win.rank <= 3
                                ? 'text-emerald-700'
                                : 'text-slate-700'
                            }
                          >
                            {win.rankLabel}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : branch.scoringMode === 'time_asc' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">No. BIB</th>
                  <th className="py-2.5 px-3">Nama Atlet &amp; Lembaga MI</th>
                  <th className="py-2.5 px-3 w-24">Seri (Heat)</th>
                  <th className="py-2.5 px-3 w-24">Lintasan</th>
                  <th className="py-2.5 px-3 w-36">Catatan Waktu (dtk)</th>
                  <th className="py-2.5 pl-3 text-right">Peringkat Otomatis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {participants.map((p) => {
                  const entry = getOrInitScore(p.id);
                  const win = winnerByParticipantId.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono-num text-xs font-semibold">
                        {p.bibNumber}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{p.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {madrasahMap.get(p.madrasahId)?.name}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min={1}
                          value={entry.heatNumber ?? 1}
                          onChange={(e) =>
                            updateScore(p.id, (prev) => ({
                              ...prev,
                              heatNumber: Number(e.target.value || 1),
                            }))
                          }
                          className="w-16 px-2 py-1.5 border border-slate-300 rounded font-mono-num text-xs"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min={1}
                          max={8}
                          value={entry.laneNumber ?? 1}
                          onChange={(e) =>
                            updateScore(p.id, (prev) => ({
                              ...prev,
                              laneNumber: Number(e.target.value || 1),
                            }))
                          }
                          className="w-16 px-2 py-1.5 border border-slate-300 rounded font-mono-num text-xs"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          placeholder="0.00"
                          value={entry.timeSeconds ?? ''}
                          onChange={(e) =>
                            updateScore(p.id, (prev) => ({
                              ...prev,
                              timeSeconds: Number(e.target.value || 0),
                            }))
                          }
                          className="w-28 px-2.5 py-1.5 border border-slate-300 rounded font-mono-num text-sm"
                        />
                      </td>
                      <td className="py-2.5 pl-3 text-right text-xs font-bold">
                        {win ? (
                          <span className="text-emerald-700">{win.rankLabel}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">No. BIB</th>
                  <th className="py-2.5 px-3">Nama Atlet &amp; Lembaga MI</th>
                  <th className="py-2.5 px-1.5 text-center">Penyisihan 1-3 (m)</th>
                  <th className="py-2.5 px-1.5 text-center">Final 1-3 (m)</th>
                  <th className="py-2.5 px-3 text-right">Terbaik</th>
                  <th className="py-2.5 pl-3 text-right">Juara</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {participants.map((p) => {
                  const entry = getOrInitScore(p.id);
                  const attempts = entry.attempts ?? [0, 0, 0, 0, 0, 0];
                  const best = computeBestAttempt(attempts);
                  const win = winnerByParticipantId.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono-num font-semibold">{p.bibNumber}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-sm text-slate-900">{p.fullName}</div>
                        <div className="text-slate-500">
                          {madrasahMap.get(p.madrasahId)?.name}
                        </div>
                      </td>
                      <td className="py-2.5 px-1.5">
                        <div className="flex items-center justify-center gap-1">
                          {[0, 1, 2].map((i) => (
                            <input
                              key={i}
                              type="number"
                              step="0.01"
                              min={0}
                              value={attempts[i] || ''}
                              placeholder="0.0"
                              onChange={(e) => handleAttemptChange(p.id, i, e.target.value)}
                              className="w-14 px-1.5 py-1 border border-slate-300 rounded text-center font-mono-num"
                            />
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-1.5">
                        <div className="flex items-center justify-center gap-1">
                          {[3, 4, 5].map((i) => (
                            <input
                              key={i}
                              type="number"
                              step="0.01"
                              min={0}
                              value={attempts[i] || ''}
                              placeholder="0.0"
                              onChange={(e) => handleAttemptChange(p.id, i, e.target.value)}
                              className="w-14 px-1.5 py-1 border border-emerald-200 rounded text-center font-mono-num"
                            />
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold text-sm text-slate-900">
                        {best > 0 ? `${best.toFixed(2)} m` : '—'}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-bold">
                        {win ? (
                          <span className="text-emerald-700">{win.rankLabel}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Auto-Computed Winners Preview */}
      {winners.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Award className="w-5 h-5 text-emerald-700" />
            <h3 className="text-base font-bold text-slate-900">
              Penetapan Juara Otomatis — {branch.name} (
              {selectedCategory === 'putra' ? 'Putra' : 'Putri'})
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {winners.map((w) => (
              <div
                key={w.participant.id}
                className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-emerald-800">{w.rankLabel}</div>
                  <div className="text-sm font-bold text-slate-900 truncate mt-0.5">
                    {w.participant.fullName}
                  </div>
                  <div className="text-xs text-slate-600 truncate">{w.madrasahName}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold font-mono-num text-slate-900">
                    {w.scoreDisplay}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {w.medalType === 'harapan' ? 'Piagam' : `Medali ${w.medalType}`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
