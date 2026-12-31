import React, { useEffect, useMemo, useState } from 'react';
import { History, X, AlertTriangle, Loader2 } from 'lucide-react';
import {
  sanitizeId,
  type PembagianSekolah,
  type Pengawas,
  type Sekolah,
  type SupervisionPeriod,
  type UserProfile,
} from '../types';
import {
  fetchPeriodAssignments,
  fetchPeriodPengawas,
  fetchPeriodSchools,
  pullPembagianFromPeriod,
  pullPengawasFromPeriod,
  pullSekolahFromPeriod,
} from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';

export type PullDataMode = 'sekolah' | 'pengawas' | 'pembagian';

interface PullPeriodDataModalProps {
  open: boolean;
  mode: PullDataMode;
  actor: UserProfile;
  periods: SupervisionPeriod[];
  activePeriodId: string;
  activePeriode: string;
  currentSchools: Sekolah[];
  currentPengawas: Pengawas[];
  onClose: () => void;
  onSuccess: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

const MODAL_TITLES: Record<PullDataMode, string> = {
  sekolah: 'Tarik Data Sekolah dari Periode Lain',
  pengawas: 'Tarik Data Pengawas dari Periode Lain',
  pembagian: 'Tarik Pembagian Binaan dari Periode Lain',
};

export function PullPeriodDataModal({
  open,
  mode,
  actor,
  periods,
  activePeriodId,
  activePeriode,
  currentSchools,
  currentPengawas,
  onClose,
  onSuccess,
  onToast,
}: PullPeriodDataModalProps) {
  const sourcePeriods = useMemo(
    () => periods.filter((p) => p.periodId !== activePeriodId),
    [periods, activePeriodId],
  );

  const [sourcePeriodId, setSourcePeriodId] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);
  const [pulling, setPulling] = useState(false);

  const [sourceSchools, setSourceSchools] = useState<Sekolah[]>([]);
  const [sourcePengawas, setSourcePengawas] = useState<Pengawas[]>([]);
  const [sourceAssignments, setSourceAssignments] = useState<PembagianSekolah[]>([]);

  // Options
  const [updateExisting, setUpdateExisting] = useState(false);
  const [includeMissingMaster, setIncludeMissingMaster] = useState(true);
  const [overwriteExisting, setOverwriteExisting] = useState(false);

  // Pick a sensible default source period when opened
  useEffect(() => {
    if (!open) return;
    setUpdateExisting(false);
    setIncludeMissingMaster(true);
    setOverwriteExisting(false);
    if (sourcePeriods.length > 0 && !sourcePeriods.some((p) => p.periodId === sourcePeriodId)) {
      setSourcePeriodId(sourcePeriods[0].periodId);
    }
  }, [open, sourcePeriods, sourcePeriodId]);

  // Load preview data from selected source period (read-only)
  useEffect(() => {
    if (!open || !sourcePeriodId) {
      setSourceSchools([]);
      setSourcePengawas([]);
      setSourceAssignments([]);
      return;
    }

    let cancelled = false;
    setLoadingSource(true);
    (async () => {
      try {
        if (mode === 'sekolah') {
          const data = await fetchPeriodSchools(sourcePeriodId);
          if (!cancelled) setSourceSchools(data);
        } else if (mode === 'pengawas') {
          const data = await fetchPeriodPengawas(sourcePeriodId);
          if (!cancelled) setSourcePengawas(data);
        } else {
          const [assignments, pengawas] = await Promise.all([
            fetchPeriodAssignments(sourcePeriodId),
            fetchPeriodPengawas(sourcePeriodId),
          ]);
          if (!cancelled) {
            setSourceAssignments(assignments);
            setSourcePengawas(pengawas);
          }
        }
      } catch (err) {
        if (!cancelled) {
          onToast('error', 'Gagal Memuat Data Periode Sumber', extractFriendlyError(err));
        }
      } finally {
        if (!cancelled) setLoadingSource(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, mode, sourcePeriodId, onToast]);

  const currentSchoolByNpsn = useMemo(() => {
    const map = new Map<string, Sekolah>();
    currentSchools.forEach((s) => map.set(s.npsn.trim(), s));
    return map;
  }, [currentSchools]);

  const currentPengawasByNip = useMemo(() => {
    const map = new Map<string, Pengawas>();
    currentPengawas.forEach((p) => {
      const nip = sanitizeId(p.nip || '');
      if (nip) map.set(nip, p);
    });
    return map;
  }, [currentPengawas]);

  const currentPengawasByName = useMemo(() => {
    const map = new Map<string, Pengawas>();
    currentPengawas.forEach((p) => map.set(p.nama.trim().toLowerCase(), p));
    return map;
  }, [currentPengawas]);

  const sourcePengawasById = useMemo(() => {
    const map = new Map<string, Pengawas>();
    sourcePengawas.forEach((p) => map.set(p.id, p));
    return map;
  }, [sourcePengawas]);

  const stats = useMemo(() => {
    if (mode === 'sekolah') {
      const total = sourceSchools.length;
      const existingCount = sourceSchools.filter((s) => currentSchoolByNpsn.has(s.npsn.trim())).length;
      const newCount = total - existingCount;
      return { total, newCount, existingCount, missingSchools: 0, missingPengawas: 0, alreadyAssigned: 0 };
    }
    if (mode === 'pengawas') {
      const total = sourcePengawas.length;
      const existingCount = sourcePengawas.filter((p) => {
        const nip = sanitizeId(p.nip || '');
        return nip ? currentPengawasByNip.has(nip) : false;
      }).length;
      const newCount = total - existingCount;
      return { total, newCount, existingCount, missingSchools: 0, missingPengawas: 0, alreadyAssigned: 0 };
    }
    const missingSchoolSet = new Set<string>();
    const missingPengawasSet = new Set<string>();
    let alreadyAssigned = 0;
    sourceAssignments.forEach((a) => {
      const targetSchool = currentSchoolByNpsn.get(a.npsn.trim());
      if (!targetSchool) {
        missingSchoolSet.add(a.npsn.trim());
      } else if (targetSchool.statusBinaan === 'Sudah Dibina') {
        alreadyAssigned++;
      }
      const sp = sourcePengawasById.get(a.pengawasId);
      const nip = sanitizeId(sp?.nip || '');
      const name = (sp?.nama || a.pengawasNama).trim().toLowerCase();
      if (!(nip && currentPengawasByNip.has(nip)) && !currentPengawasByName.has(name)) {
        missingPengawasSet.add(sp?.nip || a.pengawasNama);
      }
    });
    return {
      total: sourceAssignments.length,
      newCount: Math.max(0, sourceAssignments.length - alreadyAssigned),
      existingCount: alreadyAssigned,
      missingSchools: missingSchoolSet.size,
      missingPengawas: missingPengawasSet.size,
      alreadyAssigned,
    };
  }, [
    mode,
    sourceSchools,
    sourcePengawas,
    sourceAssignments,
    currentSchoolByNpsn,
    currentPengawasByNip,
    currentPengawasByName,
    sourcePengawasById,
  ]);

  if (!open) return null;

  const selectedPeriod = sourcePeriods.find((p) => p.periodId === sourcePeriodId);
  const sourcePeriodName = selectedPeriod?.periodName || sourcePeriodId;

  const canSubmit = (() => {
    if (!sourcePeriodId || loadingSource || pulling || stats.total === 0) return false;
    if (mode === 'sekolah' || mode === 'pengawas') {
      return updateExisting ? stats.total > 0 : stats.newCount > 0;
    }
    if (includeMissingMaster) {
      return overwriteExisting ? stats.total > 0 : stats.newCount > 0 || stats.missingSchools > 0 || stats.missingPengawas > 0;
    }
    return overwriteExisting ? stats.total > 0 : stats.newCount > 0;
  })();

  const handlePull = async () => {
    if (!sourcePeriodId) return;
    setPulling(true);
    try {
      if (mode === 'sekolah') {
        const res = await pullSekolahFromPeriod(
          actor,
          sourcePeriodId,
          sourcePeriodName,
          activePeriodId,
          { updateExisting },
        );
        const parts: string[] = [];
        if (res.imported > 0) parts.push(`${res.imported} baru ditambahkan`);
        if (res.updated > 0) parts.push(`${res.updated} diperbarui`);
        onToast(
          res.imported + res.updated > 0 ? 'success' : 'warning',
          parts.length > 0 ? `Tarik Sekolah Selesai: ${parts.join(', ')}` : 'Tidak ada sekolah baru ditarik',
          res.skipped.length > 0 ? `${res.skipped.length} baris dilewati.` : `Sumber: periode ${sourcePeriodName}.`,
        );
      } else if (mode === 'pengawas') {
        const res = await pullPengawasFromPeriod(
          actor,
          sourcePeriodId,
          sourcePeriodName,
          activePeriodId,
          { updateExisting },
        );
        const parts: string[] = [];
        if (res.imported > 0) parts.push(`${res.imported} baru ditambahkan`);
        if (res.updated > 0) parts.push(`${res.updated} diperbarui`);
        onToast(
          res.imported + res.updated > 0 ? 'success' : 'warning',
          parts.length > 0 ? `Tarik Pengawas Selesai: ${parts.join(', ')}` : 'Tidak ada pengawas baru ditarik',
          res.skipped.length > 0 ? `${res.skipped.length} baris dilewati.` : `Sumber: periode ${sourcePeriodName}.`,
        );
      } else {
        const res = await pullPembagianFromPeriod(
          actor,
          sourcePeriodId,
          sourcePeriodName,
          activePeriodId,
          activePeriode,
          { includeMissingMaster, overwriteExisting },
        );
        const extras: string[] = [];
        if (res.addedSchools > 0) extras.push(`${res.addedSchools} sekolah`);
        if (res.addedPengawas > 0) extras.push(`${res.addedPengawas} pengawas`);
        onToast(
          res.assigned > 0 || extras.length > 0 ? 'success' : 'warning',
          `Tarik Pembagian Selesai: ${res.assigned} penugasan diterapkan`,
          extras.length > 0
            ? `Ikut menarik ${extras.join(' & ')} dari periode ${sourcePeriodName}.`
            : res.skipped.length > 0
              ? `${res.skipped.length} baris dilewati.`
              : `Sumber: periode ${sourcePeriodName}.`,
        );
      }
      await onSuccess();
      onClose();
    } catch (err) {
      onToast('error', 'Gagal Menarik Data', extractFriendlyError(err));
    } finally {
      setPulling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-navy-900 flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">{MODAL_TITLES[mode]}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tujuan: <span className="font-semibold text-slate-700">Periode {activePeriode}</span> · Data di periode sumber tetap utuh dan tidak berubah.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pulling}
            className="p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Source Selector & Options */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
          {sourcePeriods.length === 0 ? (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
              Belum ada periode lain yang tersedia untuk dijadikan sumber data.
            </div>
          ) : (
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="w-full sm:w-72">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Periode Sumber
                </label>
                <select
                  value={sourcePeriodId}
                  onChange={(e) => setSourcePeriodId(e.target.value)}
                  disabled={pulling}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {sourcePeriods.map((p) => (
                    <option key={p.periodId} value={p.periodId}>
                      Periode {p.periodName}
                    </option>
                  ))}
                </select>
              </div>
              {!loadingSource && (
                <p className="text-xs text-slate-600 tabular-nums">
                  Ditemukan <strong className="text-slate-900">{stats.total}</strong> data ·{' '}
                  <strong className="text-emerald-700">{stats.newCount}</strong> baru ·{' '}
                  <strong className="text-slate-700">{stats.existingCount}</strong> sudah ada
                </p>
              )}
            </div>
          )}

          {mode === 'sekolah' && sourcePeriods.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={updateExisting}
                  onChange={(e) => setUpdateExisting(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-navy-900 focus:ring-blue-600"
                />
                <span>
                  Perbarui / lengkapi sekolah yang NPSN-nya sudah ada di periode {activePeriode} (pembagian pengawas tetap aman).
                </span>
              </label>
              <p className="text-[11px] text-slate-500 pl-5">
                Sekolah baru ditarik dalam status Belum Dibina. Untuk menyalin penugasan pengawas, gunakan tombol Tarik Periode di menu Pembagian Binaan.
              </p>
            </div>
          )}

          {mode === 'pengawas' && sourcePeriods.length > 0 && (
            <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-700 pt-1">
              <input
                type="checkbox"
                checked={updateExisting}
                onChange={(e) => setUpdateExisting(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-navy-900 focus:ring-blue-600"
              />
              <span>
                Perbarui biodata pengawas yang NIP-nya sudah ada di periode {activePeriode} (email aktif tetap diizinkan login langsung).
              </span>
            </label>
          )}

          {mode === 'pembagian' && sourcePeriods.length > 0 && (
            <div className="space-y-2 pt-1">
              {(stats.missingSchools > 0 || stats.missingPengawas > 0) && !loadingSource && (
                <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Di periode {activePeriode} belum terdapat{' '}
                    {stats.missingSchools > 0 ? <strong>{stats.missingSchools} sekolah</strong> : null}
                    {stats.missingSchools > 0 && stats.missingPengawas > 0 ? ' dan ' : null}
                    {stats.missingPengawas > 0 ? <strong>{stats.missingPengawas} pengawas</strong> : null}
                    {' '}dari periode sumber.
                  </span>
                </div>
              )}
              <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={includeMissingMaster}
                  onChange={(e) => setIncludeMissingMaster(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-navy-900 focus:ring-blue-600"
                />
                <span>
                  Ikut tarik data sekolah & pengawas yang belum tersedia di periode {activePeriode}.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-navy-900 focus:ring-blue-600"
                />
                <span>
                  Timpa pembagian bagi sekolah yang sudah memiliki pengawas di periode {activePeriode} (riwayat lama tetap diarsipkan).
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Preview Table */}
        <div className="flex-1 overflow-auto p-4">
          {loadingSource ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-navy-900" />
              <span>Memuat pratinjau data dari periode {sourcePeriodName}...</span>
            </div>
          ) : stats.total === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Tidak ada data {mode === 'sekolah' ? 'sekolah' : mode === 'pengawas' ? 'pengawas' : 'pembagian binaan aktif'} pada periode {sourcePeriodName}.
            </div>
          ) : mode === 'sekolah' ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-3">NPSN</th>
                  <th className="py-2 pr-3">Nama Sekolah</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Kecamatan</th>
                  <th className="py-2">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sourceSchools.slice(0, 50).map((s) => {
                  const exists = currentSchoolByNpsn.has(s.npsn.trim());
                  return (
                    <tr key={s.id}>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap">{s.npsn}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{s.namaSekolah}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{s.statusSekolah}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{s.kecamatan}</td>
                      <td className="py-2 whitespace-nowrap">
                        {exists ? (
                          <span className={updateExisting ? 'text-blue-700 font-medium' : 'text-slate-400'}>
                            {updateExisting ? 'Perbarui' : 'Sudah ada (lewati)'}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Baru</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : mode === 'pengawas' ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-3">NIP</th>
                  <th className="py-2 pr-3">Nama Lengkap</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sourcePengawas.slice(0, 50).map((p) => {
                  const nip = sanitizeId(p.nip || '');
                  const exists = nip ? currentPengawasByNip.has(nip) : false;
                  return (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap">{p.nip}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{p.nama}</td>
                      <td className="py-2 pr-3 text-slate-600">{p.email || '-'}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{p.status === 'active' ? 'Aktif' : 'Nonaktif'}</td>
                      <td className="py-2 whitespace-nowrap">
                        {exists ? (
                          <span className={updateExisting ? 'text-blue-700 font-medium' : 'text-slate-400'}>
                            {updateExisting ? 'Perbarui' : 'Sudah ada (lewati)'}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Baru</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-3">NPSN</th>
                  <th className="py-2 pr-3">Nama Sekolah</th>
                  <th className="py-2 pr-3">Kecamatan</th>
                  <th className="py-2 pr-3">Pengawas Binaan</th>
                  <th className="py-2">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sourceAssignments.slice(0, 50).map((a) => {
                  const targetSchool = currentSchoolByNpsn.get(a.npsn.trim());
                  const already = targetSchool?.statusBinaan === 'Sudah Dibina';
                  return (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap">{a.npsn}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{a.namaSekolah}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{a.kecamatan}</td>
                      <td className="py-2 pr-3 text-slate-700">{a.pengawasNama}</td>
                      <td className="py-2 whitespace-nowrap">
                        {already ? (
                          <span className={overwriteExisting ? 'text-amber-700 font-medium' : 'text-slate-400'}>
                            {overwriteExisting ? 'Timpa' : 'Sudah dibina (lewati)'}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Siap ditarik</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {stats.total > 50 && (
            <p className="text-[11px] text-slate-400 text-center mt-3">
              Menampilkan 50 dari {stats.total} data pertama sebagai pratinjau.
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={pulling}
            className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handlePull}
            disabled={!canSubmit}
            className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
          >
            {pulling
              ? 'Menarik Data...'
              : mode === 'pembagian'
                ? 'Tarik Pembagian Sekarang'
                : 'Tarik Data Sekarang'}
          </button>
        </div>
      </div>
    </div>
  );
}
