import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  AlertTriangle,
  Save,
  Search,
  Scale,
  Archive,
  Download,
  Upload,
  History,
  X,
} from 'lucide-react';
import {
  KECAMATAN_LUMAJANG,
  formatTimestamp,
  sanitizeId,
  type PembagianSekolah,
  type Pengawas,
  type RiwayatPembagian,
  type Sekolah,
  type SupervisionPeriod,
  type UserProfile,
} from '../types';
import {
  assignMultipleSchools,
  assignSingleSchoolAtomic,
  importPembagianBatch,
  unassignSchoolAtomic,
} from '../lib/dataService';
import {
  downloadPembagianTemplate,
  parsePembagianExcel,
  type ParsedPembagianRow,
} from '../lib/exportUtils';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';
import { PullPeriodDataModal } from './PullPeriodDataModal';

interface PembagianPageProps {
  profile: UserProfile;
  schools: Sekolah[];
  pengawasList: Pengawas[];
  assignments: PembagianSekolah[];
  riwayat: RiwayatPembagian[];
  periods: SupervisionPeriod[];
  activePeriodId: string;
  activePeriode: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function PembagianPage({
  profile,
  schools,
  pengawasList,
  assignments,
  riwayat,
  periods,
  activePeriodId,
  activePeriode,
  onRefresh,
  onToast,
}: PembagianPageProps) {
  const isAdmin = profile.role === 'super_admin';
  const activePengawas = useMemo(
    () => pengawasList.filter((p) => p.status === 'active'),
    [pengawasList],
  );

  const [tab, setTab] = useState<'manual' | 'matriks' | 'riwayat'>(
    isAdmin ? 'manual' : 'matriks',
  );

  // Manual assignment state (strictly bound to active isolated period)
  const [selectedPengawasId, setSelectedPengawasId] = useState('');
  const periode = activePeriode;
  const [tanggalMulai, setTanggalMulai] = useState(new Date().toISOString().slice(0, 10));
  const [tanggalSelesai, setTanggalSelesai] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [filterKec, setFilterKec] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [searchSekolah, setSearchSekolah] = useState('');
  const [selectedSchoolIds, setSelectedSchoolIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Matrix filter
  const [matrixKec, setMatrixKec] = useState('');
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixBusy, setMatrixBusy] = useState(false);
  const [pendingMatrixAction, setPendingMatrixAction] = useState<{
    sekolah: Sekolah;
    targetPengawas: Pengawas;
    mode: 'assign' | 'unassign';
    source?: 'matriks' | 'pengganti';
  } | null>(null);

  // Pull from previous period & Excel import state
  const fileRef = useRef<HTMLInputElement>(null);
  const [pullModalOpen, setPullModalOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ParsedPembagianRow[] | null>(null);
  const [importOverwrite, setImportOverwrite] = useState(false);
  const [importing, setImporting] = useState(false);

  const previewAnalysis = useMemo(() => {
    if (!importPreview) return null;
    const schoolByNpsn = new Map<string, Sekolah>();
    schools.forEach((s) => schoolByNpsn.set(s.npsn.trim(), s));

    const pengawasByNip = new Map<string, Pengawas>();
    const pengawasByName = new Map<string, Pengawas>();
    pengawasList.forEach((p) => {
      const nip = sanitizeId(p.nip || '');
      if (nip) pengawasByNip.set(nip, p);
      const name = p.nama.trim().toLowerCase();
      if (name) pengawasByName.set(name, p);
    });

    const seenNpsn = new Set<string>();
    let ready = 0;
    let alreadyAssigned = 0;
    let missingSchool = 0;
    let missingPengawas = 0;
    let invalid = 0;

    const rows = importPreview.map((row) => {
      const cleanNpsn = row.npsn.trim();
      if (!cleanNpsn) {
        invalid++;
        return { row, status: 'npsn_kosong' as const, school: undefined, pengawas: undefined };
      }
      if (seenNpsn.has(cleanNpsn)) {
        invalid++;
        return { row, status: 'duplikat' as const, school: undefined, pengawas: undefined };
      }
      seenNpsn.add(cleanNpsn);

      const school = schoolByNpsn.get(cleanNpsn);
      if (!school) {
        missingSchool++;
        return { row, status: 'sekolah_tidak_ada' as const, school: undefined, pengawas: undefined };
      }

      const cleanNip = sanitizeId(row.nipPengawas || '');
      const cleanName = (row.namaPengawas || '').trim().toLowerCase();
      const pengawas =
        (cleanNip ? pengawasByNip.get(cleanNip) : undefined) ||
        (cleanName ? pengawasByName.get(cleanName) : undefined);

      if (!pengawas) {
        missingPengawas++;
        return { row, status: 'pengawas_tidak_ada' as const, school, pengawas: undefined };
      }

      if (school.statusBinaan === 'Sudah Dibina') {
        alreadyAssigned++;
        return { row, status: 'sudah_dibina' as const, school, pengawas };
      }

      ready++;
      return { row, status: 'siap' as const, school, pengawas };
    });

    return { rows, ready, alreadyAssigned, missingSchool, missingPengawas, invalid };
  }, [importPreview, schools, pengawasList]);

  const unassignedCount = useMemo(
    () => schools.filter((s) => s.statusBinaan === 'Belum Dibina').length,
    [schools],
  );

  const filteredManualSchools = useMemo(() => {
    const q = searchSekolah.trim().toLowerCase();
    return schools.filter((s) => {
      if (filterKec && s.kecamatan !== filterKec) return false;
      if (onlyUnassigned && s.statusBinaan !== 'Belum Dibina') return false;
      if (q && !s.namaSekolah.toLowerCase().includes(q) && !s.npsn.includes(q)) return false;
      return true;
    });
  }, [schools, filterKec, onlyUnassigned, searchSekolah]);

  const filteredMatrixSchools = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    return schools.filter((s) => {
      if (matrixKec && s.kecamatan !== matrixKec) return false;
      if (q && !s.namaSekolah.toLowerCase().includes(q) && !s.npsn.includes(q)) return false;
      return true;
    });
  }, [schools, matrixKec, matrixSearch]);

  // Workload balance advisory
  const workloadStats = useMemo(() => {
    const counts = activePengawas.map((p) => {
      const assigned = schools.filter((s) => s.assignedPengawasId === p.id);
      return { pengawas: p, count: assigned.length, schools: assigned };
    });
    const totalAssigned = counts.reduce((sum, c) => sum + c.count, 0);
    const avg = counts.length > 0 ? totalAssigned / counts.length : 0;
    return {
      counts: counts.sort((a, b) => b.count - a.count),
      avg,
      unassigned: schools.filter((s) => s.statusBinaan === 'Belum Dibina').length,
    };
  }, [activePengawas, schools]);

  const toggleSchool = (id: string) => {
    setSelectedSchoolIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSaveManual = async () => {
    const pengawas = activePengawas.find((p) => p.id === selectedPengawasId);
    if (!pengawas) {
      onToast('warning', 'Pilih Pengawas', 'Silakan pilih pengawas sekolah terlebih dahulu.');
      return;
    }
    if (selectedSchoolIds.length === 0) {
      onToast('warning', 'Pilih Sekolah', 'Centang minimal satu sekolah yang akan dibagikan.');
      return;
    }
    if (!tanggalMulai) {
      onToast('warning', 'Tanggal Mulai Kosong', 'Isi tanggal mulai penugasan.');
      return;
    }

    const targets = schools.filter((s) => selectedSchoolIds.includes(s.id));
    setSaving(true);
    try {
      const count = await assignMultipleSchools(
        profile,
        {
          pengawas,
          schools: targets,
          periode,
          tanggalMulai,
          tanggalSelesai,
          keterangan,
          allActiveAssignments: assignments,
        },
        activePeriodId,
      );
      setSelectedSchoolIds([]);
      setKeterangan('');
      await onRefresh();
      onToast(
        'success',
        'Pembagian Berhasil Disimpan',
        `${count} sekolah ditetapkan kepada ${pengawas.nama} untuk periode ${periode}.`,
      );
    } catch (err) {
      onToast('error', 'Gagal Menyimpan Pembagian', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleMatrixConfirm = async () => {
    if (!pendingMatrixAction) return;
    setMatrixBusy(true);
    try {
      if (pendingMatrixAction.mode === 'unassign') {
        await unassignSchoolAtomic(
          profile,
          pendingMatrixAction.sekolah,
          periode,
          'Diarsipkan melalui tabel matriks pembagian wilayah',
          activePeriodId,
        );
        onToast('info', 'Penugasan Diarsipkan', `${pendingMatrixAction.sekolah.namaSekolah} kini berstatus belum dibina.`);
      } else {
        const isReplacement = pendingMatrixAction.source === 'pengganti';
        const effectiveStart = isReplacement
          ? tanggalMulai || new Date().toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
        const effectiveEnd = isReplacement ? tanggalSelesai : '';
        const effectiveNote = isReplacement
          ? keterangan.trim() || 'Dipindahkan melalui kolom Pengawas Pengganti'
          : 'Ditetapkan melalui tabel matriks pembagian wilayah';

        await assignSingleSchoolAtomic(
          profile,
          pendingMatrixAction.sekolah,
          pendingMatrixAction.targetPengawas,
          {
            periode,
            tanggalMulai: effectiveStart,
            tanggalSelesai: effectiveEnd,
            keterangan: effectiveNote,
          },
          activePeriodId,
        );
        onToast(
          'success',
          isReplacement ? 'Pengawas Berhasil Dipindahkan' : 'Penugasan Diperbarui',
          `${pendingMatrixAction.sekolah.namaSekolah} → ${pendingMatrixAction.targetPengawas.nama}`,
        );
      }
      setPendingMatrixAction(null);
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        pendingMatrixAction.source === 'pengganti'
          ? 'Gagal Memindahkan Pengawas'
          : 'Gagal Memperbarui Matriks',
        extractFriendlyError(err),
      );
    } finally {
      setMatrixBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const parsed = await parsePembagianExcel(file);
      if (parsed.length === 0) {
        onToast(
          'warning',
          'Berkas Kosong',
          'Tidak ditemukan baris data pembagian binaan yang valid dalam berkas Excel.',
        );
        return;
      }
      setImportOverwrite(false);
      setImportPreview(parsed);
    } catch (err) {
      onToast('error', 'Gagal Membaca Berkas Excel', extractFriendlyError(err));
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.length === 0) return;
    setImporting(true);
    try {
      const res = await importPembagianBatch(
        profile,
        importPreview.map((r) => ({
          npsn: r.npsn,
          namaSekolah: r.namaSekolah,
          nipPengawas: r.nipPengawas,
          namaPengawas: r.namaPengawas,
          tanggalMulai: r.tanggalMulai,
          tanggalSelesai: r.tanggalSelesai,
          keterangan: r.keterangan,
        })),
        activePeriodId,
        activePeriode,
        schools,
        pengawasList,
        { overwriteExisting: importOverwrite },
      );
      setImportPreview(null);
      await onRefresh();
      onToast(
        res.assigned > 0 ? 'success' : 'warning',
        `Import Selesai: ${res.assigned} penugasan diterapkan`,
        res.skipped.length > 0
          ? `${res.skipped.length} baris dilewati.`
          : `Periode aktif: ${activePeriode}.`,
      );
    } catch (err) {
      onToast('error', 'Gagal Import Pembagian', extractFriendlyError(err));
    } finally {
      setImporting(false);
    }
  };

  // Shared View (Super Admin: full edit, Pengawas: read-only Matriks & Riwayat)
  return (
    <div className="space-y-5">
      {/* Unassigned alert */}
      {unassignedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Perhatian: <strong className="font-mono tabular-nums">{unassignedCount}</strong> sekolah belum memiliki pengawas binaan utama.
            </span>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setTab('manual');
                setOnlyUnassigned(true);
              }}
              className="text-xs font-semibold text-amber-900 hover:underline whitespace-nowrap"
            >
              Tampilkan sekolah belum dibina
            </button>
          )}
        </div>
      )}

      {/* Segmented tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('manual')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'manual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              A. Pembagian Manual
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('matriks')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'matriks' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isAdmin ? 'B. Tabel Matriks' : 'A. Tabel Matriks'}
          </button>
          <button
            type="button"
            onClick={() => setTab('riwayat')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'riwayat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isAdmin ? 'C. Riwayat & Pemerataan' : 'B. Riwayat & Pemerataan'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => downloadPembagianTemplate()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Template
              </button>
              <button
                type="button"
                onClick={() => setPullModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                Tarik Periode
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Excel
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleFileChange}
              />
            </>
          )}
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>{isAdmin ? 'Periode Aktif:' : 'Mode Lihat Saja · Periode:'}</span>
            <span className="px-2.5 py-1 font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg">
              {activePeriode}
            </span>
          </div>
        </div>
      </div>

      {/* TAB A: Pembagian Manual */}
      {isAdmin && tab === 'manual' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Control Panel */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Konfigurasi Penugasan</h3>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Pilih Pengawas Sekolah *
              </label>
              <select
                value={selectedPengawasId}
                onChange={(e) => setSelectedPengawasId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">-- Pilih Pengawas Aktif --</option>
                {activePengawas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama} ({schools.filter((s) => s.assignedPengawasId === p.id).length} binaan)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Tanggal Mulai *
                </label>
                <input
                  type="date"
                  value={tanggalMulai}
                  onChange={(e) => setTanggalMulai(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Tanggal Berakhir
                </label>
                <input
                  type="date"
                  value={tanggalSelesai}
                  onChange={(e) => setTanggalSelesai(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Keterangan / Catatan Penugasan
              </label>
              <textarea
                rows={2}
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                placeholder="Contoh: SK Kepala Dinas Nomor ..."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1">
              <p>
                Sekolah dipilih: <strong className="font-mono tabular-nums text-navy-900">{selectedSchoolIds.length}</strong>
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Sistem mencegah penugasan ganda otomatis. Jika sekolah terpilih sudah memiliki pengawas lama, penugasan lama diarsipkan sebagai riwayat.
              </p>
            </div>

            <button
              type="button"
              disabled={saving || !selectedPengawasId || selectedSchoolIds.length === 0}
              onClick={handleSaveManual}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan Transaksi...' : 'Simpan Pembagian'}
            </button>
          </div>

          {/* School Selection Table */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchSekolah}
                  onChange={(e) => setSearchSekolah(e.target.value)}
                  placeholder="Cari sekolah atau NPSN..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <select
                value={filterKec}
                onChange={(e) => setFilterKec(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Semua Kecamatan</option>
                {KECAMATAN_LUMAJANG.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={onlyUnassigned}
                  onChange={(e) => setOnlyUnassigned(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Belum dibina saja
              </label>
            </div>

            <div className="max-h-[540px] overflow-auto">
              {filteredManualSchools.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Tidak ada sekolah sesuai filter.
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 w-10">
                        <input
                          type="checkbox"
                          checked={
                            filteredManualSchools.length > 0 &&
                            filteredManualSchools.every((s) => selectedSchoolIds.includes(s.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedSchoolIds(filteredManualSchools.map((s) => s.id));
                            } else {
                              setSelectedSchoolIds([]);
                            }
                          }}
                          aria-label="Pilih semua sekolah"
                        />
                      </th>
                      <th className="px-3 py-2.5">Sekolah</th>
                      <th className="px-3 py-2.5">Kecamatan</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Pengawas Saat Ini</th>
                      <th className="px-3 py-2.5 min-w-[185px]">Pengawas Pengganti</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredManualSchools.map((s) => {
                      const checked = selectedSchoolIds.includes(s.id);
                      const isOther =
                        checked &&
                        selectedPengawasId &&
                        s.assignedPengawasId &&
                        s.assignedPengawasId !== selectedPengawasId;
                      const replacementOptions = activePengawas.filter(
                        (p) => p.id !== s.assignedPengawasId,
                      );
                      return (
                        <tr
                          key={s.id}
                          onClick={() => toggleSchool(s.id)}
                          className={`cursor-pointer transition-colors ${checked ? 'bg-blue-50/70' : 'hover:bg-slate-50'}`}
                        >
                          <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSchool(s.id)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-medium text-slate-900">{s.namaSekolah}</p>
                            <p className="text-[11px] font-mono text-slate-500">{s.npsn}</p>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{s.kecamatan}</td>
                          <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{s.statusSekolah}</td>
                          <td className="px-3 py-2.5">
                            {s.assignedPengawasNama ? (
                              <span className={isOther ? 'text-amber-800 font-medium' : 'text-slate-700'}>
                                {s.assignedPengawasNama}
                                {isOther ? ' (akan dipindah)' : ''}
                              </span>
                            ) : (
                              <span className="text-amber-700 font-medium">Belum dibina</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <select
                              aria-label={`Pengawas pengganti untuk ${s.namaSekolah}`}
                              value={
                                pendingMatrixAction?.source === 'pengganti' &&
                                pendingMatrixAction.sekolah.id === s.id
                                  ? pendingMatrixAction.targetPengawas.id
                                  : ''
                              }
                              disabled={matrixBusy || replacementOptions.length === 0}
                              onChange={(e) => {
                                const target = replacementOptions.find((p) => p.id === e.target.value);
                                if (!target) return;
                                setPendingMatrixAction({
                                  sekolah: s,
                                  targetPengawas: target,
                                  mode: 'assign',
                                  source: 'pengganti',
                                });
                              }}
                              className="w-full min-w-[165px] max-w-[220px] px-2 py-1.5 text-[11px] bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-50"
                            >
                              <option value="">
                                {replacementOptions.length === 0
                                  ? 'Tidak ada pengganti'
                                  : '-- Pilih pengganti --'}
                              </option>
                              {replacementOptions.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nama}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB B: Tabel Matriks */}
      {tab === 'matriks' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  placeholder="Cari nama sekolah..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <select
                value={matrixKec}
                onChange={(e) => setMatrixKec(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Semua Kecamatan</option>
                {KECAMATAN_LUMAJANG.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
            <p className="text-xs text-slate-500">
              {isAdmin
                ? 'Klik sel matriks untuk menetapkan atau memindahkan pengawas utama (maks. 1 pengawas aktif per sekolah).'
                : 'Tampilan lihat saja. Perubahan pembagian sekolah binaan dilakukan oleh Super Admin.'}
            </p>
          </div>

          {activePengawas.length === 0 || filteredMatrixSchools.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Diperlukan minimal 1 pengawas aktif dan 1 sekolah untuk menampilkan tabel matriks.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-20 bg-navy-900 text-white">
                  <tr>
                    <th className="sticky left-0 z-30 bg-navy-900 px-4 py-3 text-left font-semibold min-w-[210px] border-r border-white/15">
                      Nama Pengawas
                    </th>
                    {filteredMatrixSchools.map((s) => (
                      <th
                        key={s.id}
                        className="px-3 py-2.5 text-center font-medium min-w-[115px] max-w-[140px] border-r border-white/10"
                      >
                        <div className="truncate font-semibold" title={s.namaSekolah}>{s.namaSekolah}</div>
                        <div className="text-[10px] text-blue-200 font-normal">{s.kecamatan}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activePengawas.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="sticky left-0 z-10 bg-white px-4 py-2.5 border-r border-slate-200">
                        <p className="font-semibold text-slate-900 truncate max-w-[190px]">{p.nama}</p>
                        <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                          {schools.filter((s) => s.assignedPengawasId === p.id).length} binaan
                        </p>
                      </td>
                      {filteredMatrixSchools.map((s) => {
                        const isAssigned = s.assignedPengawasId === p.id;
                        return (
                          <td
                            key={s.id}
                            className="p-1.5 text-center border-r border-slate-100"
                          >
                            {isAdmin ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingMatrixAction({
                                    sekolah: s,
                                    targetPengawas: p,
                                    mode: isAssigned ? 'unassign' : 'assign',
                                  })
                                }
                                title={
                                  isAssigned
                                    ? `Hapus penugasan ${s.namaSekolah} dari ${p.nama}`
                                    : `Tetapkan ${s.namaSekolah} ke ${p.nama}`
                                }
                                className={`w-full h-9 rounded-md flex items-center justify-center transition-colors ${
                                  isAssigned
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                    : 'text-slate-300 hover:bg-blue-50 hover:text-blue-700'
                                }`}
                              >
                                {isAssigned ? <Check className="w-4 h-4 stroke-[2.5]" /> : <span>—</span>}
                              </button>
                            ) : (
                              <div
                                title={
                                  isAssigned
                                    ? `${s.namaSekolah} dibina oleh ${p.nama}`
                                    : 'Tidak ditugaskan'
                                }
                                className={`w-full h-9 rounded-md flex items-center justify-center ${
                                  isAssigned
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'text-slate-300'
                                }`}
                              >
                                {isAssigned ? <Check className="w-4 h-4 stroke-[2.5]" /> : <span>—</span>}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB C: Riwayat & Analisis Pemerataan */}
      {tab === 'riwayat' && (
        <div className="space-y-6">
          {/* Advisory Workload Balance */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-navy-800" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Analisis Pemerataan Beban Pengawasan (Rekomendasi)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Rata-rata ideal saat ini:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {workloadStats.avg.toFixed(1)}
                  </strong>{' '}
                  sekolah/pengawas · Keputusan akhir tetap berada pada Administrator Utama.
                </p>
              </div>
            </div>
            {workloadStats.counts.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Belum ada pengawas aktif untuk dianalisis.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {workloadStats.counts.map(({ pengawas, count }) => {
                  const diff = count - workloadStats.avg;
                  const statusText =
                    count === 0
                      ? 'Belum mendapat binaan'
                      : diff > 2
                        ? 'Beban di atas rata-rata'
                        : diff < -2
                          ? 'Dapat ditambah binaan'
                          : 'Seimbang';
                  const statusColor =
                    count === 0
                      ? 'text-amber-700'
                      : diff > 2
                        ? 'text-red-700'
                        : diff < -2
                          ? 'text-blue-700'
                          : 'text-emerald-700';

                  return (
                    <div key={pengawas.id} className="border border-slate-200 rounded-lg p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{pengawas.nama}</p>
                        <p className={`text-[11px] mt-0.5 ${statusColor}`}>{statusText}</p>
                      </div>
                      <span className="text-lg font-bold font-mono tabular-nums text-navy-900 shrink-0">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Assignment Archive & History Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
              <Archive className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Riwayat Perubahan Pembagian Sekolah ({riwayat.length})
              </h3>
            </div>
            {riwayat.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Belum ada catatan perubahan pembagian sekolah.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                      <th className="px-4 py-3">Waktu</th>
                      <th className="px-4 py-3">Sekolah</th>
                      <th className="px-4 py-3">Periode</th>
                      <th className="px-4 py-3">Pengawas Lama</th>
                      <th className="px-4 py-3">Pengawas Baru</th>
                      <th className="px-4 py-3">Alasan / Catatan</th>
                      <th className="px-4 py-3">Diubah Oleh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {riwayat.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                          {formatTimestamp(r.tanggalPerubahan, true)}
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-slate-900">{r.namaSekolah}</p>
                          <p className="text-[11px] font-mono text-slate-500">{r.npsn}</p>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{r.periode}</td>
                        <td className="px-4 py-2.5 text-slate-600">{r.pengawasLamaNama || '-'}</td>
                        <td className="px-4 py-2.5 font-medium text-navy-900">{r.pengawasBaruNama || '-'}</td>
                        <td className="px-4 py-2.5 text-slate-600 max-w-[220px]">{r.alasanPerubahan || '-'}</td>
                        <td className="px-4 py-2.5 text-slate-600">{r.userNama}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Matrix Action Confirm */}
      <ConfirmModal
        open={Boolean(pendingMatrixAction)}
        variant={pendingMatrixAction?.mode === 'unassign' ? 'danger' : 'primary'}
        title={
          pendingMatrixAction?.mode === 'unassign'
            ? 'Arsipkan Penugasan Sekolah?'
            : 'Konfirmasi Penetapan / Pemindahan'
        }
        description={
          pendingMatrixAction?.mode === 'unassign'
            ? `Penugasan ${pendingMatrixAction.sekolah.namaSekolah} dari ${pendingMatrixAction.targetPengawas.nama} akan diarsipkan (tidak dihapus) dan status sekolah menjadi Belum Dibina.`
            : pendingMatrixAction?.sekolah.assignedPengawasId
              ? `${pendingMatrixAction.sekolah.namaSekolah} saat ini dibina oleh ${pendingMatrixAction.sekolah.assignedPengawasNama}. Pindahkan ke ${pendingMatrixAction.targetPengawas.nama} untuk periode ${periode}?`
              : `Tetapkan ${pendingMatrixAction?.sekolah.namaSekolah} sebagai sekolah binaan ${pendingMatrixAction?.targetPengawas.nama} untuk periode ${periode}?`
        }
        confirmLabel={pendingMatrixAction?.mode === 'unassign' ? 'Ya, Arsipkan' : 'Ya, Tetapkan'}
        loading={matrixBusy}
        onConfirm={handleMatrixConfirm}
        onCancel={() => setPendingMatrixAction(null)}
      />

      {/* Excel Import Preview Modal */}
      {isAdmin && importPreview && previewAnalysis && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Pratinjau Import Pembagian Binaan ({importPreview.length} baris)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Periode {activePeriode} · <strong className="text-emerald-700">{previewAnalysis.ready}</strong> siap diterapkan ·{' '}
                  <strong className="text-amber-700">{previewAnalysis.alreadyAssigned}</strong> sudah dibina ·{' '}
                  <strong className="text-red-700">
                    {previewAnalysis.missingSchool + previewAnalysis.missingPengawas + previewAnalysis.invalid}
                  </strong>{' '}
                  tidak cocok/duplikat
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                disabled={importing}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 space-y-2">
              <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={importOverwrite}
                  onChange={(e) => setImportOverwrite(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-navy-900 focus:ring-blue-600"
                />
                <span>
                  Timpa pembagian bagi sekolah yang sudah memiliki pengawas di periode {activePeriode} (penugasan lama tetap diarsipkan sebagai riwayat).
                </span>
              </label>
              {(previewAnalysis.missingSchool > 0 || previewAnalysis.missingPengawas > 0) && (
                <p className="text-[11px] text-amber-800 pl-5">
                  Pastikan sekolah (berdasarkan NPSN) dan pengawas (berdasarkan NIP atau Nama) sudah terdaftar di periode {activePeriode}, atau tarik terlebih dahulu dari periode sebelumnya.
                </p>
              )}
            </div>

            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-3">NPSN</th>
                    <th className="py-2 pr-3">Sekolah</th>
                    <th className="py-2 pr-3">Pengawas Binaan</th>
                    <th className="py-2 pr-3">Mulai</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewAnalysis.rows.slice(0, 60).map(({ row, status, school, pengawas }, idx) => (
                    <tr key={`${row.npsn}-${idx}`}>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap">{row.npsn || '-'}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900">
                        {school?.namaSekolah || row.namaSekolah || '-'}
                      </td>
                      <td className="py-2 pr-3 text-slate-700">
                        <div>{pengawas?.nama || row.namaPengawas || '-'}</div>
                        {row.nipPengawas && (
                          <div className="text-[10px] font-mono text-slate-400">{row.nipPengawas}</div>
                        )}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-600">{row.tanggalMulai}</td>
                      <td className="py-2 whitespace-nowrap">
                        {status === 'siap' && (
                          <span className="text-emerald-700 font-medium">Siap diterapkan</span>
                        )}
                        {status === 'sudah_dibina' && (
                          <span className={importOverwrite ? 'text-amber-700 font-medium' : 'text-slate-400'}>
                            {importOverwrite ? 'Akan ditimpa' : 'Sudah dibina (lewati)'}
                          </span>
                        )}
                        {status === 'sekolah_tidak_ada' && (
                          <span className="text-red-700 font-medium">Sekolah tidak ditemukan</span>
                        )}
                        {status === 'pengawas_tidak_ada' && (
                          <span className="text-red-700 font-medium">Pengawas tidak ditemukan</span>
                        )}
                        {status === 'duplikat' && (
                          <span className="text-amber-700 font-medium">Duplikat di berkas</span>
                        )}
                        {status === 'npsn_kosong' && (
                          <span className="text-red-700 font-medium">NPSN kosong</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {previewAnalysis.rows.length > 60 && (
                <p className="text-[11px] text-slate-400 text-center mt-3">
                  Menampilkan 60 dari {previewAnalysis.rows.length} baris pertama sebagai pratinjau.
                </p>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                disabled={importing}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={
                  importing ||
                  (importOverwrite
                    ? previewAnalysis.ready + previewAnalysis.alreadyAssigned === 0
                    : previewAnalysis.ready === 0)
                }
                className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
              >
                {importing ? 'Menerapkan...' : 'Terapkan Pembagian'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pull from Previous Period Modal */}
      {isAdmin && (
        <PullPeriodDataModal
          open={pullModalOpen}
          mode="pembagian"
          actor={profile}
          periods={periods}
          activePeriodId={activePeriodId}
          activePeriode={activePeriode}
          currentSchools={schools}
          currentPengawas={pengawasList}
          onClose={() => setPullModalOpen(false)}
          onSuccess={onRefresh}
          onToast={onToast}
        />
      )}
    </div>
  );
}
