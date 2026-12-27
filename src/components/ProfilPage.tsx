import React, { useEffect, useState } from 'react';
import { Save, ShieldCheck, Calendar, Plus, X } from 'lucide-react';
import {
  JABATAN_PENGAWAS_OPTIONS,
  KECAMATAN_LUMAJANG,
  PANGKAT_GOLONGAN_OPTIONS,
  PERIODE_OPTIONS,
  STATUS_LABELS,
  mergePeriodeOptions,
  type UserProfile,
} from '../types';
import { saveActivePeriode, saveCustomPeriodes, updateOwnProfile } from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';

interface ProfilPageProps {
  profile: UserProfile;
  activePeriode: string;
  customPeriodes?: string[];
  onProfileUpdated: () => Promise<void>;
  onPeriodeUpdated: (p: string) => void;
  onCustomPeriodesUpdated?: (list: string[]) => void;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function ProfilPage({
  profile,
  activePeriode,
  customPeriodes = [],
  onProfileUpdated,
  onPeriodeUpdated,
  onCustomPeriodesUpdated,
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

  const [periodeInput, setPeriodeInput] = useState(activePeriode);
  const [manualPeriode, setManualPeriode] = useState('');
  const [savingPeriode, setSavingPeriode] = useState(false);

  useEffect(() => {
    setPeriodeInput(activePeriode);
  }, [activePeriode]);

  const periodeOptions = mergePeriodeOptions(customPeriodes, activePeriode);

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

  const handleSavePeriode = async () => {
    setSavingPeriode(true);
    try {
      await saveActivePeriode(profile, periodeInput);
      onPeriodeUpdated(periodeInput);
      onToast('success', 'Periode Diperbarui', `Periode aktif diubah menjadi ${periodeInput}.`);
    } catch (err) {
      onToast('error', 'Gagal Menyimpan Periode', extractFriendlyError(err));
    } finally {
      setSavingPeriode(false);
    }
  };

  const handleAddManualPeriode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualPeriode.replace(/\|/g, ' ').trim();
    if (cleaned.length < 2) {
      onToast('warning', 'Periode Terlalu Pendek', 'Tuliskan nama periode minimal 2 karakter, contoh: 2028/2029.');
      return;
    }
    if (cleaned.length > 40) {
      onToast('warning', 'Periode Terlalu Panjang', 'Nama periode maksimal 40 karakter.');
      return;
    }

    setSavingPeriode(true);
    try {
      const isDefault = (PERIODE_OPTIONS as readonly string[]).includes(cleaned);
      if (!isDefault && !customPeriodes.includes(cleaned)) {
        const updatedList = await saveCustomPeriodes(profile, [...customPeriodes, cleaned]);
        onCustomPeriodesUpdated?.(updatedList);
      }
      await saveActivePeriode(profile, cleaned);
      onPeriodeUpdated(cleaned);
      setPeriodeInput(cleaned);
      setManualPeriode('');
      onToast('success', 'Periode Ditambahkan & Diaktifkan', `Periode aktif sekarang adalah ${cleaned}.`);
    } catch (err) {
      onToast('error', 'Gagal Menambahkan Periode', extractFriendlyError(err));
    } finally {
      setSavingPeriode(false);
    }
  };

  const handleRemoveCustomPeriode = async (target: string) => {
    if (target === activePeriode) {
      onToast('warning', 'Periode Sedang Aktif', 'Pilih periode aktif lain terlebih dahulu sebelum menghapus periode ini.');
      return;
    }
    setSavingPeriode(true);
    try {
      const next = customPeriodes.filter((item) => item !== target);
      const updated = await saveCustomPeriodes(profile, next);
      onCustomPeriodesUpdated?.(updated);
      onToast('info', 'Periode Dihapus', `"${target}" dihapus dari daftar pilihan.`);
    } catch (err) {
      onToast('error', 'Gagal Menghapus Periode', extractFriendlyError(err));
    } finally {
      setSavingPeriode(false);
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

      {/* Admin Portal Settings */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Calendar className="w-4 h-4 text-navy-900" />
              <h3 className="text-sm font-semibold text-slate-900">Pengaturan Periode Tahun Pengawasan</h3>
            </div>
            <p className="text-xs text-slate-500">
              Periode aktif digunakan sebagai acuan default pada pembagian sekolah binaan dan laporan resmi. Anda dapat memilih dari daftar atau menambahkan periode secara manual.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Pilih Periode Tersedia
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={periodeInput}
                onChange={(e) => setPeriodeInput(e.target.value)}
                className="px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {periodeOptions.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={savingPeriode}
                onClick={handleSavePeriode}
                className="px-4 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
              >
                {savingPeriode ? 'Menyimpan...' : 'Terapkan Periode'}
              </button>
            </div>
          </div>

          <form onSubmit={handleAddManualPeriode} className="pt-4 border-t border-slate-100">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Tambah Periode Manual
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                maxLength={40}
                value={manualPeriode}
                onChange={(e) => setManualPeriode(e.target.value)}
                placeholder="Contoh: 2028/2029 atau 2026/2027 Ganjil"
                className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={savingPeriode || manualPeriode.trim().length < 2}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah & Terapkan
              </button>
            </div>
          </form>

          {customPeriodes.length > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <p className="text-[11px] font-medium text-slate-500 mb-2">
                Periode tambahan yang tersimpan:
              </p>
              <div className="flex flex-wrap gap-2">
                {customPeriodes.map((item) => (
                  <span
                    key={item}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-lg border ${
                      item === activePeriode
                        ? 'bg-blue-50 border-blue-200 text-blue-900 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {item}
                    {item !== activePeriode && (
                      <button
                        type="button"
                        disabled={savingPeriode}
                        onClick={() => handleRemoveCustomPeriode(item)}
                        title={`Hapus periode ${item}`}
                        className="text-slate-400 hover:text-red-700 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}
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
    </div>
  );
}
