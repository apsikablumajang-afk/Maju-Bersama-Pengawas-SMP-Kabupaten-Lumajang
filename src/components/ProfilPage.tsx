import React, { useEffect, useMemo, useState } from 'react';
import {
  Save,
  ShieldCheck,
  Calendar,
  Plus,
  CheckCircle2,
  DatabaseBackup,
  ArrowRightLeft,
  Trash2,
  Pencil,
  X,
} from 'lucide-react';
import {
  JABATAN_PENGAWAS_OPTIONS,
  KECAMATAN_LUMAJANG,
  PANGKAT_GOLONGAN_OPTIONS,
  STATUS_LABELS,
  parsePeriodYears,
  toPeriodId,
  type LegacyMigrationSummary,
  type SupervisionPeriod,
  type UserProfile,
} from '../types';
import {
  activatePeriod,
  createPeriod,
  deletePeriod,
  getPeriodDataSummary,
  migrateLegacyDataToPeriod,
  updateOwnProfile,
  updatePeriod,
  type PeriodDataSummary,
} from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';

interface ProfilPageProps {
  profile: UserProfile;
  periods: SupervisionPeriod[];
  activePeriodId: string;
  activePeriode: string;
  legacyStatus?: LegacyMigrationSummary | null;
  onProfileUpdated: () => Promise<void>;
  onPeriodChanged: (nextPeriodId?: string, nextPeriodName?: string) => Promise<void>;
  onLegacyMigrated: (targetPeriodId: string) => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function ProfilPage({
  profile,
  periods,
  activePeriodId,
  activePeriode,
  legacyStatus,
  onProfileUpdated,
  onPeriodChanged,
  onLegacyMigrated,
  onToast,
}: ProfilPageProps) {
  const isAdmin = profile.role === 'super_admin';

  const [fullName, setFullName] = useState(profile.fullName);
  const [nomorHp, setNomorHp] = useState(profile.nomorHp);
  const [pangkat, setPangkat] = useState(profile.pangkat || 'Pembina (IV/a)');
  const [jabatan, setJabatan] = useState(profile.jabatan || 'Pengawas Sekolah Ahli Madya');
  const [kecamatanTugas, setKecamatanTugas] = useState(profile.kecamatanTugas || '');
  const [photoUrl, setPhotoUrl] = useState(profile.photoUrl || '');
  const [notifEnabled, setNotifEnabled] = useState(profile.notifEnabled !== false);
  const [saving, setSaving] = useState(false);

  const [manualPeriode, setManualPeriode] = useState('');
  const [activateOnCreate, setActivateOnCreate] = useState(false);
  const [savingPeriode, setSavingPeriode] = useState(false);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [checkingDeleteId, setCheckingDeleteId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupervisionPeriod | null>(null);
  const [deleteSummary, setDeleteSummary] = useState<PeriodDataSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editTarget, setEditTarget] = useState<SupervisionPeriod | null>(null);
  const [editName, setEditName] = useState('');
  const [editStartYear, setEditStartYear] = useState('');
  const [editEndYear, setEditEndYear] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const suggestedTargetId = useMemo(() => {
    if (!periods.length) return activePeriodId;
    if (legacyStatus?.suggestedPeriodName) {
      const targetId = toPeriodId(legacyStatus.suggestedPeriodName);
      const exact = periods.find((p) => p.periodId === targetId);
      if (exact) return exact.periodId;
    }
    const p2026 = periods.find((p) => p.periodName === '2026' || p.periodId === toPeriodId('2026'));
    if (p2026) return p2026.periodId;
    return activePeriodId;
  }, [periods, activePeriodId, legacyStatus?.suggestedPeriodName]);

  const [migrationTargetId, setMigrationTargetId] = useState(suggestedTargetId);
  const [migrating, setMigrating] = useState(false);

  useEffect(() => {
    setMigrationTargetId(suggestedTargetId);
  }, [suggestedTargetId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      onToast('warning', 'Nama Tidak Valid', 'Nama lengkap minimal 2 karakter.');
      return;
    }
    if (photoUrl.trim() && !/^https?:\/\//i.test(photoUrl.trim())) {
      onToast('warning', 'URL Foto Tidak Valid', 'Gunakan tautan gambar diawali http:// atau https://.');
      return;
    }
    setSaving(true);
    try {
      await updateOwnProfile(profile.uid, {
        fullName,
        nomorHp,
        pangkat,
        jabatan,
        kecamatanTugas,
        photoUrl,
        notifEnabled,
      });
      await onProfileUpdated();
      onToast('success', 'Profil Diperbarui', 'Perubahan profil Anda telah tersimpan.');
    } catch (err) {
      onToast('error', 'Gagal Memperbarui', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleActivatePeriod = async (target: SupervisionPeriod) => {
    if (target.periodId === activePeriodId) return;
    setActivatingId(target.periodId);
    try {
      await activatePeriod(profile, target);
      await onPeriodChanged(target.periodId, target.periodName);
      onToast(
        'success',
        'Periode Aktif Diubah',
        `Seluruh data operasional kini menggunakan ruang penyimpanan periode ${target.periodName}.`,
      );
    } catch (err) {
      onToast('error', 'Gagal Mengaktifkan Periode', extractFriendlyError(err));
    } finally {
      setActivatingId(null);
    }
  };

  const handleAddManualPeriode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualPeriode.replace(/\|/g, ' ').trim();
    if (cleaned.length < 2) {
      onToast('warning', 'Periode Terlalu Pendek', 'Tuliskan nama periode minimal 2 karakter, contoh: 2028 atau 2028/2029.');
      return;
    }
    if (cleaned.length > 40) {
      onToast('warning', 'Periode Terlalu Panjang', 'Nama periode maksimal 40 karakter.');
      return;
    }

    setSavingPeriode(true);
    try {
      const created = await createPeriod(profile, cleaned, activateOnCreate);
      setManualPeriode('');
      if (activateOnCreate) {
        await onPeriodChanged(created.periodId, created.periodName);
        onToast(
          'success',
          'Periode Baru Dibuat & Diaktifkan',
          `Ruang penyimpanan kosong periode ${created.periodName} siap digunakan.`,
        );
      } else {
        await onPeriodChanged();
        onToast(
          'success',
          'Periode Baru Ditambahkan',
          `Ruang penyimpanan kosong periode ${created.periodName} berhasil dibuat tanpa menyalin data lama.`,
        );
      }
    } catch (err) {
      onToast('error', 'Gagal Menambahkan Periode', extractFriendlyError(err));
    } finally {
      setSavingPeriode(false);
    }
  };

  const handleMigrateLegacy = async () => {
    const targetPeriod = periods.find((p) => p.periodId === migrationTargetId);
    if (!targetPeriod) {
      onToast('warning', 'Pilih Periode Tujuan', 'Pilih periode tahun pengawasan tujuan terlebih dahulu.');
      return;
    }
    setMigrating(true);
    try {
      const res = await migrateLegacyDataToPeriod(profile, targetPeriod);
      await onLegacyMigrated(targetPeriod.periodId);
      onToast(
        'success',
        'Migrasi Data Lama Berhasil',
        `${res.migratedCount} dokumen berhasil disalin ke periode ${targetPeriod.periodName}. Cadangan data lama tetap aman tersimpan.`,
      );
    } catch (err) {
      onToast('error', 'Gagal Memigrasikan Data', extractFriendlyError(err));
    } finally {
      setMigrating(false);
    }
  };

  const handleRequestDeletePeriod = async (target: SupervisionPeriod) => {
    if (target.periodId === activePeriodId) {
      onToast('warning', 'Periode Sedang Aktif', 'Aktifkan periode lain terlebih dahulu sebelum menghapus periode ini.');
      return;
    }
    if (periods.length <= 1) {
      onToast('warning', 'Tidak Dapat Dihapus', 'Minimal harus tersisa satu periode tahun pengawasan di dalam sistem.');
      return;
    }
    setCheckingDeleteId(target.periodId);
    try {
      const summary = await getPeriodDataSummary(target.periodId);
      setDeleteSummary(summary);
      setDeleteTarget(target);
    } catch (err) {
      onToast('error', 'Gagal Memeriksa Isi Periode', extractFriendlyError(err));
    } finally {
      setCheckingDeleteId(null);
    }
  };

  const handleConfirmDeletePeriod = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deletePeriod(profile, deleteTarget);
      const deletedName = deleteTarget.periodName;
      setDeleteTarget(null);
      setDeleteSummary(null);
      await onPeriodChanged();
      onToast(
        'success',
        'Periode Dihapus',
        res.deletedDocs > 0
          ? `Periode ${deletedName} beserta ${res.deletedDocs} dokumen di dalamnya berhasil dihapus.`
          : `Periode kosong ${deletedName} berhasil dihapus dari daftar.`,
      );
    } catch (err) {
      onToast('error', 'Gagal Menghapus Periode', extractFriendlyError(err));
    } finally {
      setDeleting(false);
    }
  };

  const openEditPeriod = (target: SupervisionPeriod) => {
    setEditTarget(target);
    setEditName(target.periodName);
    setEditStartYear(target.startYear ? String(target.startYear) : '');
    setEditEndYear(target.endYear ? String(target.endYear) : '');
  };

  const handleEditNameChange = (val: string) => {
    setEditName(val);
    const parsed = parsePeriodYears(val);
    if (parsed.startYear !== null) {
      setEditStartYear(String(parsed.startYear));
      setEditEndYear(parsed.endYear !== null ? String(parsed.endYear) : String(parsed.startYear));
    }
  };

  const handleSaveEditPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;

    const cleanName = editName.replace(/\|/g, ' ').trim();
    if (cleanName.length < 2) {
      onToast('warning', 'Nama Periode Terlalu Pendek', 'Tuliskan nama periode minimal 2 karakter.');
      return;
    }

    const startYear = editStartYear.trim() === '' ? null : Number(editStartYear.trim());
    const endYear = editEndYear.trim() === '' ? null : Number(editEndYear.trim());

    setSavingEdit(true);
    try {
      const updated = await updatePeriod(profile, editTarget, {
        periodName: cleanName,
        startYear,
        endYear,
      });
      const isActiveEdited = editTarget.periodId === activePeriodId;
      setEditTarget(null);
      await onPeriodChanged(
        isActiveEdited ? updated.periodId : undefined,
        isActiveEdited ? updated.periodName : undefined,
      );
      onToast(
        'success',
        'Periode Diperbarui',
        `Informasi periode diubah menjadi "${updated.periodName}". Seluruh data di dalamnya tetap aman.`,
      );
    } catch (err) {
      onToast('error', 'Gagal Memperbarui Periode', extractFriendlyError(err));
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Profile card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-4 pb-5 mb-5 border-b border-slate-200">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={profile.fullName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full object-cover border border-slate-200"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-navy-900 text-white text-xl font-bold flex items-center justify-center">
              {profile.fullName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <h2 className="text-lg font-bold text-slate-900">{profile.fullName}</h2>
            <p className="text-xs text-slate-500">
              {isAdmin ? 'Administrator Utama (Super Admin)' : 'Pengawas Sekolah SMP'} · {STATUS_LABELS[profile.approvalStatus]}
            </p>
            <p className="text-xs text-slate-600 mt-0.5">{profile.email}</p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NIP (ubah melalui Permohonan jika perlu)</label>
              <input
                type="text"
                disabled
                value={profile.nip || '-'}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-100 border border-slate-200 rounded-lg text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Akun</label>
              <input
                type="email"
                disabled
                value={profile.email}
                className="w-full px-3 py-2 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nomor HP / WhatsApp</label>
              <input
                type="text"
                value={nomorHp}
                onChange={(e) => setNomorHp(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan Wilayah Tugas</label>
              <select
                value={kecamatanTugas}
                onChange={(e) => setKecamatanTugas(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">-- Pilih Kecamatan --</option>
                {KECAMATAN_LUMAJANG.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pangkat / Golongan</label>
              <select
                value={pangkat}
                onChange={(e) => setPangkat(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {PANGKAT_GOLONGAN_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Jabatan</label>
              <select
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {JABATAN_PENGAWAS_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">URL Foto Profil (opsional)</label>
              <input
                type="url"
                value={photoUrl}
                onChange={(e) => setPhotoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 pt-2 cursor-pointer">
            <input
              type="checkbox"
              checked={notifEnabled}
              onChange={(e) => setNotifEnabled(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Aktifkan pemberitahuan notifikasi dalam aplikasi
          </label>

          <div className="pt-4 border-t border-slate-200 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </div>

      {/* Admin Portal Settings: Isolated Multi-Period Storage Manager */}
      {isAdmin ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Calendar className="w-4 h-4 text-navy-900" />
              <h3 className="text-sm font-semibold text-slate-900">Pengaturan Periode Tahun Pengawasan</h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Setiap periode memiliki ruang penyimpanan data tersendiri dan tidak saling bercampur. Mengganti periode aktif akan memperbarui tampilan data seluruh menu operasional secara serentak. Pengaturan profil tetap bersifat global.
            </p>
          </div>

          {/* Available periods table */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-medium text-slate-700">
                Daftar Periode Tersedia ({periods.length})
              </span>
              <span className="text-[11px] text-slate-500">
                Aktif saat ini: <span className="font-mono font-semibold text-slate-900">{activePeriode}</span>
              </span>
            </div>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                    <th className="px-4 py-2.5">Periode</th>
                    <th className="px-4 py-2.5">Rentang Tahun</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periods.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-5 text-center text-slate-500">
                        Belum ada periode terdaftar.
                      </td>
                    </tr>
                  ) : (
                    periods.map((p) => {
                      const isCurrent = p.periodId === activePeriodId;
                      const yearText =
                        p.startYear && p.endYear && p.startYear !== p.endYear
                          ? `${p.startYear}–${p.endYear}`
                          : p.startYear
                            ? `${p.startYear}`
                            : '-';
                      return (
                        <tr key={p.periodId} className={isCurrent ? 'bg-blue-50/40' : 'hover:bg-slate-50'}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {p.periodName}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                            {yearText}
                          </td>
                          <td className="px-4 py-2.5">
                            {isCurrent ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Aktif
                              </span>
                            ) : (
                              <span className="text-slate-500">Tidak Aktif</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {isCurrent ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span className="text-[11px] font-medium text-blue-800 mr-1">Digunakan</span>
                                <button
                                  type="button"
                                  disabled={savingPeriode || deleting || savingEdit}
                                  onClick={() => openEditPeriod(p)}
                                  title={`Edit periode ${p.periodName}`}
                                  aria-label={`Edit periode ${p.periodName}`}
                                  className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 rounded-md disabled:opacity-40 transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={activatingId === p.periodId || checkingDeleteId === p.periodId || savingPeriode || deleting || savingEdit}
                                  onClick={() => handleActivatePeriod(p)}
                                  className="px-3 py-1 text-[11px] font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-md disabled:opacity-50"
                                >
                                  {activatingId === p.periodId ? 'Mengaktifkan...' : 'Aktifkan'}
                                </button>
                                <button
                                  type="button"
                                  disabled={activatingId === p.periodId || checkingDeleteId === p.periodId || savingPeriode || deleting || savingEdit}
                                  onClick={() => openEditPeriod(p)}
                                  title={`Edit periode ${p.periodName}`}
                                  aria-label={`Edit periode ${p.periodName}`}
                                  className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 rounded-md disabled:opacity-40 transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={periods.length <= 1 || activatingId === p.periodId || checkingDeleteId === p.periodId || savingPeriode || deleting || savingEdit}
                                  onClick={() => handleRequestDeletePeriod(p)}
                                  title={`Hapus periode ${p.periodName}`}
                                  aria-label={`Hapus periode ${p.periodName}`}
                                  className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-md disabled:opacity-40 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add new isolated period */}
          <form onSubmit={handleAddManualPeriode} className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tambah Periode Baru (Manual)
              </label>
              <p className="text-[11px] text-slate-500">
                Periode baru selalu dimulai dalam kondisi kosong tanpa menyalin data dari periode sebelumnya.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                maxLength={40}
                value={manualPeriode}
                onChange={(e) => setManualPeriode(e.target.value)}
                placeholder="Contoh: 2028 atau 2028/2029"
                className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={savingPeriode || manualPeriode.trim().length < 2}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {savingPeriode
                  ? 'Menyimpan...'
                  : activateOnCreate
                    ? 'Tambah & Aktifkan'
                    : 'Tambah Periode'}
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={activateOnCreate}
                onChange={(e) => setActivateOnCreate(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              Langsung aktifkan setelah periode dibuat
            </label>
          </form>

          {/* Safe Admin-Verified Legacy Migration Box */}
          {legacyStatus?.hasLegacyData && !legacyStatus.migrated && (
            <div className="pt-4 border-t border-slate-100">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <DatabaseBackup className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950 leading-relaxed">
                    <p className="font-semibold">
                      Ditemukan Data Lama di Penyimpanan Sebelumnya ({legacyStatus.total} dokumen)
                    </p>
                    <p className="text-amber-900/90 mt-0.5">
                      Sekolah: <span className="font-mono font-semibold">{legacyStatus.counts.sekolah}</span> · Pengawas: <span className="font-mono font-semibold">{legacyStatus.counts.pengawas}</span> · Pembagian: <span className="font-mono font-semibold">{legacyStatus.counts.pembagian_sekolah}</span> · Riwayat: <span className="font-mono font-semibold">{legacyStatus.counts.riwayat_pembagian}</span> · Pengumuman: <span className="font-mono font-semibold">{legacyStatus.counts.pengumuman}</span> · Permohonan: <span className="font-mono font-semibold">{legacyStatus.counts.permohonan}</span>.
                    </p>
                    <p className="text-amber-900/85 mt-1">
                      Pilih periode tujuan untuk menyalin data lama tersebut. Data asli tetap tersimpan aman sebagai cadangan dan tidak akan dihapus.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <select
                    value={migrationTargetId}
                    onChange={(e) => setMigrationTargetId(e.target.value)}
                    className="px-3 py-1.5 text-xs font-mono bg-white border border-amber-300 rounded-lg text-slate-900"
                  >
                    {periods.map((p) => (
                      <option key={p.periodId} value={p.periodId}>
                        Periode {p.periodName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={migrating || !migrationTargetId}
                    onClick={handleMigrateLegacy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-800 hover:bg-amber-900 rounded-lg disabled:opacity-60 whitespace-nowrap"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    {migrating ? 'Menyalin Data...' : 'Pindahkan Salinan ke Periode Terpilih'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {legacyStatus?.migrated && (
            <div className="pt-3 border-t border-slate-100">
              <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Data lama telah disalin ke ruang periode{' '}
                  <strong className="font-mono">
                    {periods.find((p) => p.periodId === legacyStatus.migratedToPeriodId)?.periodName ||
                      legacyStatus.migratedToPeriodId}
                  </strong>
                  . Cadangan penyimpanan awal tetap terjaga.
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Calendar className="w-5 h-5 text-navy-900 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Periode Tahun Pengawasan Aktif</p>
              <p className="text-xs text-slate-500">
                Pengaturan periode dikelola oleh Super Admin. Profil akun Anda tetap tersimpan lintas periode.
              </p>
            </div>
          </div>
          <span className="px-3 py-1 text-xs font-mono font-semibold text-slate-900 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
            {activePeriode}
          </span>
        </div>
      )}

      {/* Password / Security note */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 leading-relaxed">
          <p className="font-semibold text-slate-900 mb-0.5">Keamanan Kata Sandi & Pemulihan Akun</p>
          <p>
            Akun Anda terhubung melalui autentikasi Google terverifikasi. Untuk mengubah kata sandi atau mengaktifkan verifikasi dua langkah, gunakan pengaturan keamanan Akun Google Anda. Portal ini tidak pernah menyimpan kata sandi pengguna.
          </p>
        </div>
      </div>

      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">Edit Periode Pengawasan</h3>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditTarget(null)}
                aria-label="Tutup dialog"
                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEditPeriod} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Periode *
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={editName}
                  onChange={(e) => handleEditNameChange(e.target.value)}
                  placeholder="Contoh: 2026 atau 2026/2027"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tahun Mulai (opsional)
                  </label>
                  <input
                    type="number"
                    min={1990}
                    max={2150}
                    value={editStartYear}
                    onChange={(e) => setEditStartYear(e.target.value)}
                    placeholder="2026"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tahun Akhir (opsional)
                  </label>
                  <input
                    type="number"
                    min={1990}
                    max={2150}
                    value={editEndYear}
                    onChange={(e) => setEditEndYear(e.target.value)}
                    placeholder="2027"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Mengubah nama atau rentang tahun periode tidak memindahkan maupun menghapus data sekolah, pengawas, pembagian binaan, pengumuman, dan permohonan yang tersimpan di dalam periode ini.
              </p>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || editName.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        variant="danger"
        title={`Hapus Periode ${deleteTarget?.periodName || ''}?`}
        description={
          deleteSummary && deleteSummary.total > 0
            ? `Peringatan: Periode "${deleteTarget?.periodName}" berisi ${deleteSummary.total} dokumen (Sekolah: ${deleteSummary.sekolah}, Pengawas: ${deleteSummary.pengawas}, Pembagian: ${deleteSummary.pembagian_sekolah}, Riwayat: ${deleteSummary.riwayat_pembagian}, Pengumuman: ${deleteSummary.pengumuman}, Permohonan: ${deleteSummary.permohonan}). Menghapus periode ini akan menghapus permanen seluruh data di dalam periode tersebut dan mencatat tindakan pada Audit Aktivitas. Periode lain tidak terpengaruh.`
            : `Periode "${deleteTarget?.periodName}" saat ini kosong dan akan dihapus permanen dari daftar periode. Periode lain serta pengaturan profil tidak terpengaruh.`
        }
        confirmLabel={deleteSummary && deleteSummary.total > 0 ? 'Ya, Hapus Periode & Data' : 'Ya, Hapus Periode'}
        loading={deleting}
        onConfirm={handleConfirmDeletePeriod}
        onCancel={() => {
          if (deleting) return;
          setDeleteTarget(null);
          setDeleteSummary(null);
        }}
      />
    </div>
  );
}
