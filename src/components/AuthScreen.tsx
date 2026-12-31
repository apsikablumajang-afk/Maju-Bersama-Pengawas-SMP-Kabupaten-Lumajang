import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ShieldCheck,
  Clock,
  XCircle,
  Ban,
  LogOut,
  CheckCircle2,
  ArrowRight,
  Building2,
  FileCheck2,
  MapPin,
} from 'lucide-react';
import {
  JABATAN_PENGAWAS_OPTIONS,
  JENJANG_OPTIONS,
  KECAMATAN_LUMAJANG,
  PANGKAT_GOLONGAN_OPTIONS,
  type UserProfile,
} from '../types';
import { registerPengawasAccount } from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';

const CAMPUS_IMAGE = '/src/assets/images/lumajang_portal_campus_1798364363233.jpg';

interface AuthScreenProps {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  onGoogleLogin: () => Promise<void>;
  onLogout: () => Promise<void>;
  onProfileUpdated: (profile: UserProfile) => void;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function AuthScreen({
  firebaseUser,
  profile,
  authLoading,
  onGoogleLogin,
  onLogout,
  onProfileUpdated,
  onToast,
}: AuthScreenProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [resubmitMode, setResubmitMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [fullName, setFullName] = useState(profile?.fullName || firebaseUser?.displayName || '');
  const [nip, setNip] = useState(profile?.nip || '');
  const [nik, setNik] = useState(profile?.nik || '');
  const [pangkat, setPangkat] = useState(profile?.pangkat || 'Pembina (IV/a)');
  const [jabatan, setJabatan] = useState(profile?.jabatan || 'Pengawas Sekolah Ahli Madya');
  const [jenjang, setJenjang] = useState(profile?.jenjang || 'SMP');
  const [nomorHp, setNomorHp] = useState(profile?.nomorHp || '');
  const [kecamatanTugas, setKecamatanTugas] = useState(profile?.kecamatanTugas || '');
  const [keterangan, setKeterangan] = useState(profile?.keterangan || '');
  const [formError, setFormError] = useState('');

  const handleLoginClick = async () => {
    setSigningIn(true);
    setFormError('');
    try {
      await onGoogleLogin();
    } catch (err) {
      const msg = extractFriendlyError(err);
      setFormError(msg);
      onToast('error', 'Gagal Masuk', msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFormError('');

    if (fullName.trim().length < 2) {
      setFormError('Nama lengkap wajib diisi (minimal 2 karakter).');
      return;
    }
    const cleanNip = nip.replace(/\s+/g, '');
    if (!/^[0-9]{6,25}$/.test(cleanNip)) {
      setFormError('NIP harus berupa angka minimal 6 digit (tanpa spasi/simbol).');
      return;
    }
    if (!nomorHp.trim()) {
      setFormError('Nomor HP / WhatsApp aktif wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const saved = await registerPengawasAccount(
        firebaseUser.uid,
        firebaseUser.email || '',
        {
          fullName: fullName.trim(),
          nip: cleanNip,
          nik: nik.trim(),
          pangkat,
          jabatan,
          jenjang,
          nomorHp: nomorHp.trim(),
          kecamatanTugas,
          keterangan: keterangan.trim(),
          photoUrl: firebaseUser.photoURL || '',
        },
        resubmitMode && profile?.approvalStatus === 'rejected',
        profile,
      );
      setResubmitMode(false);
      onProfileUpdated(saved);
      onToast(
        'success',
        'Pendaftaran Terkirim',
        'Data Anda telah masuk antrean persetujuan Administrator Utama.',
      );
    } catch (err) {
      const msg = extractFriendlyError(err);
      setFormError(msg);
      onToast('error', 'Pendaftaran Gagal', msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Loading state
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-navy-900 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-600">Memverifikasi sesi pengguna...</p>
        </div>
      </div>
    );
  }

  // Case 1: Logged in + profile pending approval
  if (firebaseUser && profile && profile.approvalStatus === 'pending') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mb-5">
            <Clock className="w-6 h-6" />
          </div>
          <p className="text-xs font-medium text-amber-800 mb-1">Status Akun: Menunggu Persetujuan</p>
          <h1 className="text-xl font-bold text-slate-900 mb-3">
            Pendaftaran Sedang Ditinjau
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Terima kasih, <span className="font-semibold text-slate-900">{profile.fullName}</span>.
            Data registrasi pengawas sekolah Anda telah diterima dan email Google Anda telah terverifikasi.
            Silakan menunggu persetujuan dari Administrator Utama Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang.
          </p>
          <div className="border-t border-b border-slate-200 py-4 mb-6 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Email Terverifikasi</span>
              <span className="font-medium text-slate-900 truncate">{profile.email}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">NIP</span>
              <span className="font-mono tabular-nums text-slate-900">{profile.nip || '-'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Jabatan</span>
              <span className="text-slate-900">{profile.jabatan || '-'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Pangkat / Golongan</span>
              <span className="text-slate-900">{profile.pangkat || '-'}</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Periksa Status
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Logged in + profile inactive
  if (firebaseUser && profile && profile.approvalStatus === 'inactive') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center mb-5">
            <Ban className="w-6 h-6" />
          </div>
          <p className="text-xs font-medium text-slate-600 mb-1">Status Akun: Dinonaktifkan</p>
          <h1 className="text-xl font-bold text-slate-900 mb-3">Akses Akun Ditangguhkan</h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Akun Anda ({profile.email}) saat ini dinonaktifkan oleh Administrator Utama.
            Hubungi administrator Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang untuk informasi pengaktifan kembali.
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Keluar dari Akun
          </button>
        </div>
      </div>
    );
  }

  // Case 3: Logged in + rejected (and not yet editing to resubmit)
  if (firebaseUser && profile && profile.approvalStatus === 'rejected' && !resubmitMode) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-700 flex items-center justify-center mb-5">
            <XCircle className="w-6 h-6" />
          </div>
          <p className="text-xs font-medium text-red-700 mb-1">Status Akun: Ditolak</p>
          <h1 className="text-xl font-bold text-slate-900 mb-3">
            Permohonan Pendaftaran Belum Disetujui
          </h1>
          <p className="text-sm text-slate-600 mb-4 leading-relaxed">
            Administrator Utama telah meninjau pendaftaran Anda dan memberikan catatan berikut:
          </p>
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6 text-sm text-red-900">
            {profile.rejectionReason || 'Tidak ada catatan tambahan.'}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setFullName(profile.fullName);
                setNip(profile.nip);
                setNik(profile.nik);
                setPangkat(profile.pangkat || 'Pembina (IV/a)');
                setJabatan(profile.jabatan || 'Pengawas Sekolah Ahli Madya');
                setJenjang(profile.jenjang || 'SMP');
                setNomorHp(profile.nomorHp);
                setKecamatanTugas(profile.kecamatanTugas);
                setKeterangan(profile.keterangan);
                setResubmitMode(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Perbaiki & Ajukan Ulang
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 4: Logged in + no profile yet (or resubmitting rejected registration) => Show Registration Form
  if (firebaseUser && (!profile || resubmitMode)) {
    return (
      <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-medium text-blue-700 mb-1">
                Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang
              </p>
              <h1 className="text-2xl font-bold text-slate-900">
                {resubmitMode ? 'Perbaikan Formulir Pendaftaran' : 'Formulir Pendaftaran Pengawas Sekolah'}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Lengkapi biodata kepegawaian Anda. Setelah dikirim, akun menunggu persetujuan Administrator Utama.
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Ganti Akun
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="flex items-center gap-3 pb-5 mb-6 border-b border-slate-200">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <div className="text-sm">
                <p className="font-medium text-slate-900">Email Google Terverifikasi</p>
                <p className="text-slate-600">{firebaseUser.email}</p>
              </div>
            </div>

            {formError && (
              <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                {formError}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nama Lengkap (beserta gelar) *
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Dr. H. Ahmad Fauzi, M.Pd."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    NIP (tanpa spasi) *
                  </label>
                  <input
                    type="text"
                    required
                    value={nip}
                    onChange={(e) => setNip(e.target.value)}
                    placeholder="197001011995011001"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    NIK (opsional)
                  </label>
                  <input
                    type="text"
                    value={nik}
                    onChange={(e) => setNik(e.target.value)}
                    placeholder="3508xxxxxxxxxxxx"
                    maxLength={20}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Pangkat / Golongan *
                  </label>
                  <select
                    value={pangkat}
                    onChange={(e) => setPangkat(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    {PANGKAT_GOLONGAN_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Jabatan Pengawas *
                  </label>
                  <select
                    value={jabatan}
                    onChange={(e) => setJabatan(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    {JABATAN_PENGAWAS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Jenjang Pengawas *
                  </label>
                  <select
                    value={jenjang}
                    onChange={(e) => setJenjang(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    {JENJANG_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nomor HP / WhatsApp Aktif *
                  </label>
                  <input
                    type="tel"
                    required
                    value={nomorHp}
                    onChange={(e) => setNomorHp(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Kecamatan Wilayah Tugas Utama (opsional)
                  </label>
                  <select
                    value={kecamatanTugas}
                    onChange={(e) => setKecamatanTugas(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    <option value="">-- Pilih Kecamatan (Opsional) --</option>
                    {KECAMATAN_LUMAJANG.map((kec) => (
                      <option key={kec} value={kec}>{kec}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Catatan / Keterangan Tambahan
                  </label>
                  <textarea
                    rows={2}
                    value={keterangan}
                    onChange={(e) => setKeterangan(e.target.value)}
                    placeholder="Contoh: SK Pengangkatan Pengawas Sekolah atau catatan wilayah binaan sebelumnya"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                {resubmitMode && (
                  <button
                    type="button"
                    onClick={() => setResubmitMode(false)}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-60"
                >
                  {submitting ? 'Mengirim Data...' : 'Kirim Permohonan Pendaftaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Case 5: Signed-out Landing / Login Split Screen
  return (
    <div className="min-h-screen bg-white grid grid-cols-1 lg:grid-cols-12 items-stretch">
      {/* Left institutional visual panel */}
      <div className="relative lg:col-span-7 bg-navy-950 min-h-[320px] lg:min-h-screen overflow-hidden flex flex-col justify-between">
        <img
          src={CAMPUS_IMAGE}
          alt="Kawasan pendidikan Kabupaten Lumajang dengan latar Gunung Semeru"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950 via-navy-950/65 to-navy-950/35" />

        <div className="relative z-10 p-8 sm:p-12">
          <p className="text-xs font-medium tracking-wide text-blue-200">
            Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang
          </p>
        </div>

        <div className="relative z-10 p-8 sm:p-12 max-w-2xl">
          <h1 className="text-3xl sm:text-4xl font-bold text-white leading-tight tracking-tight text-balance mb-4">
            Portal Wilayah Pengawasan Sekolah Jenjang SMP
          </h1>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed mb-8">
            Sistem terpadu untuk memetakan, mendistribusikan, dan memonitor pembagian sekolah binaan
            bagi seluruh Pengawas Sekolah SMP di 21 kecamatan Kabupaten Lumajang.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 border-t border-white/15 pt-6 text-slate-100">
            <div>
              <Building2 className="w-5 h-5 text-blue-300 mb-2" />
              <p className="text-sm font-semibold">Basis Data Terpusat</p>
              <p className="text-xs text-slate-300 mt-0.5">Satuan pendidikan dan profil pengawas terintegrasi.</p>
            </div>
            <div>
              <MapPin className="w-5 h-5 text-blue-300 mb-2" />
              <p className="text-sm font-semibold">Pemetaan Wilayah</p>
              <p className="text-xs text-slate-300 mt-0.5">Sebaran sekolah interaktif dan matriks binaan.</p>
            </div>
            <div>
              <FileCheck2 className="w-5 h-5 text-blue-300 mb-2" />
              <p className="text-sm font-semibold">Laporan Kedinasan</p>
              <p className="text-xs text-slate-300 mt-0.5">Ekspor resmi format Excel, PDF, dan rekam audit.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right clean authentication panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-8 sm:p-12 bg-white">
        <div className="w-full max-w-sm">
          <div className="mb-8">
            <p className="text-xs font-semibold text-blue-700 mb-2">
              {typeof window !== 'undefined' &&
              new URLSearchParams(window.location.search).get('akses') === 'pengawas'
                ? 'Tautan Akses Pengawas Sekolah'
                : 'Akses Portal Resmi'}
            </p>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight mb-2">
              {typeof window !== 'undefined' &&
              new URLSearchParams(window.location.search).get('akses') === 'pengawas'
                ? 'Portal Pengawas Sekolah SMP'
                : 'Masuk ke Dashboard'}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {typeof window !== 'undefined' &&
              new URLSearchParams(window.location.search).get('akses') === 'pengawas'
                ? 'Anda membuka tautan resmi bagi Pengguna / Pengawas Sekolah. Masuk dengan akun Google aktif Anda untuk mengakses dashboard atau mendaftarkan akun baru.'
                : 'Gunakan akun Google aktif Anda untuk masuk sebagai Administrator Utama atau mendaftar sebagai Pengawas Sekolah.'}
            </p>
          </div>

          {formError && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {formError}
            </div>
          )}

          <button
            type="button"
            onClick={handleLoginClick}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors shadow-sm disabled:opacity-60"
          >
            {signingIn ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#ffffff"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
            )}
            <span>{signingIn ? 'Menghubungkan Akun...' : 'Masuk dengan Akun Google'}</span>
          </button>

          <div className="mt-8 pt-6 border-t border-slate-200 space-y-3 text-xs text-slate-600 leading-relaxed">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <p>
                Autentikasi terverifikasi menggunakan Google Sign-In tanpa menyimpan kata sandi di dalam aplikasi.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p>
                Pengawas yang emailnya telah didaftarkan oleh Super Admin di menu Data Pengawas dapat langsung masuk. Pendaftar baru akan diarahkan ke formulir biodata untuk persetujuan.
              </p>
            </div>
          </div>

          <p className="mt-10 text-xs text-slate-400">
            Kabupaten Lumajang · Jawa Timur · 21 Kecamatan Wilayah Pengawasan
          </p>
        </div>
      </div>
    </div>
  );
}
