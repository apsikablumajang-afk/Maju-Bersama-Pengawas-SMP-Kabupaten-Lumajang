import React, { useMemo, useState } from 'react';
import {
  Check,
  AlertTriangle,
  History,
  Save,
  Search,
  Scale,
  Archive,
} from 'lucide-react';
import {
  KECAMATAN_LUMAJANG,
  PERIODE_OPTIONS,
  formatTimestamp,
  type PembagianSekolah,
  type Pengawas,
  type RiwayatPembagian,
  type Sekolah,
  type UserProfile,
} from '../types';
import {
  assignMultipleSchools,
  assignSingleSchoolAtomic,
  unassignSchoolAtomic,
} from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';

interface PembagianPageProps {
  profile: UserProfile;
  schools: Sekolah[];
  pengawasList: Pengawas[];
  assignments: PembagianSekolah[];
  riwayat: RiwayatPembagian[];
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
    isAdmin ? 'manual' : 'riwayat',
  );

  // Manual assignment state
  const [selectedPengawasId, setSelectedPengawasId] = useState('');
  const [periode, setPeriode] = useState(activePeriode);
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
  } | null>(null);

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
      const count = await assignMultipleSchools(profile, {
        pengawas,
        schools: targets,
        periode,
        tanggalMulai,
        tanggalSelesai,
        keterangan,
        allActiveAssignments: assignments,
      });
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
        );
        onToast('info', 'Penugasan Diarsipkan', `${pendingMatrixAction.sekolah.namaSekolah} kini berstatus belum dibina.`);
      } else {
        await assignSingleSchoolAtomic(
          profile,
          pendingMatrixAction.sekolah,
          pendingMatrixAction.targetPengawas,
          {
            periode,
            tanggalMulai: new Date().toISOString().slice(0, 10),
            tanggalSelesai: '',
            keterangan: 'Ditetapkan melalui tabel matriks pembagian wilayah',
          },
        );
        onToast(
          'success',
          'Penugasan Diperbarui',
          `${pendingMatrixAction.sekolah.namaSekolah} → ${pendingMatrixAction.targetPengawas.nama}`,
        );
      }
      setPendingMatrixAction(null);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Gagal Memperbarui Matriks', extractFriendlyError(err));
    } finally {
      setMatrixBusy(false);
    }
  };

  // Pengawas read-only history view
  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Riwayat Pembagian Sekolah Binaan</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Daftar riwayat penetapan dan perubahan sekolah binaan yang terkait dengan akun Anda.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {riwayat.length === 0 ? (
            <div className="p-12 text-center">
              <History className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-900">Belum Ada Riwayat Penugasan</p>
              <p className="text-xs text-slate-500 mt-1">
                Perubahan pembagian sekolah binaan akan otomatis tercatat di halaman ini.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">Sekolah</th>
                    <th className="px-4 py-3">Periode</th>
                    <th className="px-4 py-3">Pengawas Lama</th>
                    <th className="px-4 py-3">Pengawas Baru</th>
                    <th className="px-4 py-3">Alasan / Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {riwayat.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                        {formatTimestamp(r.tanggalPerubahan, true)}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{r.namaSekolah}</p>
                        <p className="text-[11px] font-mono text-slate-500">{r.npsn}</p>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-mono text-slate-700">{r.periode}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{r.pengawasLamaNama || '-'}</td>
                      <td className="px-4 py-2.5 text-xs font-medium text-navy-900">{r.pengawasBaruNama || '-'}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{r.alasanPerubahan || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Super Admin View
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
        </div>
      )}

      {/* Segmented tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('manual')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'manual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            A. Pembagian Manual
          </button>
          <button
            type="button"
            onClick={() => setTab('matriks')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'matriks' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            B. Tabel Matriks
          </button>
          <button
            type="button"
            onClick={() => setTab('riwayat')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'riwayat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            C. Riwayat & Pemerataan
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>Periode:</span>
          <select
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
          >
            {PERIODE_OPTIONS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
      </div>

      {/* TAB A: Pembagian Manual */}
      {tab === 'manual' && (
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

            <div className="max-h-[540px] overflow-y-auto">
              {filteredManualSchools.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Tidak ada sekolah sesuai filter.
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-left text-slate-600">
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
                          <td className="px-3 py-2.5 text-slate-700">{s.kecamatan}</td>
                          <td className="px-3 py-2.5 text-slate-600">{s.statusSekolah}</td>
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
              Klik sel matriks untuk menetapkan atau memindahkan pengawas utama (maks. 1 pengawas aktif per sekolah).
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
    </div>
  );
}
