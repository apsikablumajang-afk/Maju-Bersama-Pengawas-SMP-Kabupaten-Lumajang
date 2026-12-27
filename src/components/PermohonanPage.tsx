import React, { useState } from 'react';
import { MessageSquarePlus, CheckCircle2, XCircle, Send } from 'lucide-react';
import {
  formatTimestamp,
  type Permohonan,
  type RequestStatus,
  type RequestType,
  type Sekolah,
  type UserProfile,
} from '../types';
import { createPermohonan, respondPermohonan } from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';

interface PermohonanPageProps {
  profile: UserProfile;
  items: Permohonan[];
  schools: Sekolah[];
  activePeriodId: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function PermohonanPage({
  profile,
  items,
  schools,
  activePeriodId,
  onRefresh,
  onToast,
}: PermohonanPageProps) {
  const isAdmin = profile.role === 'super_admin';

  // Pengawas form
  const [jenis, setJenis] = useState<RequestType>('perubahan_pembagian');
  const [sekolahId, setSekolahId] = useState('');
  const [judul, setJudul] = useState('');
  const [pesan, setPesan] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Admin response modal
  const [activeItem, setActiveItem] = useState<Permohonan | null>(null);
  const [responseStatus, setResponseStatus] = useState<RequestStatus>('disetujui');
  const [tanggapan, setTanggapan] = useState('');
  const [responding, setResponding] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (judul.trim().length < 2 || pesan.trim().length < 2) {
      onToast('warning', 'Lengkapi Permohonan', 'Judul dan detail permohonan wajib diisi.');
      return;
    }
    const selectedSchool = schools.find((s) => s.id === sekolahId);
    setSubmitting(true);
    try {
      await createPermohonan(
        profile,
        {
          jenis,
          sekolahId: selectedSchool?.id || '',
          namaSekolah: selectedSchool?.namaSekolah || '',
          judul,
          pesan,
        },
        activePeriodId,
      );
      setJudul('');
      setPesan('');
      setSekolahId('');
      await onRefresh();
      onToast('success', 'Permohonan Terkirim', 'Administrator akan meninjau dan memberikan tanggapan.');
    } catch (err) {
      onToast('error', 'Gagal Mengirim', extractFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async () => {
    if (!activeItem) return;
    setResponding(true);
    try {
      await respondPermohonan(profile, activeItem, responseStatus, tanggapan, activePeriodId);
      setActiveItem(null);
      setTanggapan('');
      await onRefresh();
      onToast('success', 'Tanggapan Tersimpan', `Permohonan telah ditandai ${responseStatus}.`);
    } catch (err) {
      onToast('error', 'Gagal Menyimpan', extractFriendlyError(err));
    } finally {
      setResponding(false);
    }
  };

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-bold text-slate-900 mb-1">
            Ajukan Permohonan kepada Administrator
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Gunakan formulir ini untuk mengajukan koreksi data profil (seperti NIP atau pangkat) atau permohonan perubahan pembagian sekolah binaan.
          </p>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Permohonan</label>
                <select
                  value={jenis}
                  onChange={(e) => setJenis(e.target.value as RequestType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="perubahan_pembagian">Perubahan Pembagian Sekolah Binaan</option>
                  <option value="koreksi_profil">Koreksi Data Profil Kepegawaian</option>
                </select>
              </div>
              {jenis === 'perubahan_pembagian' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sekolah Terkait (opsional)</label>
                  <select
                    value={sekolahId}
                    onChange={(e) => setSekolahId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">-- Pilih Sekolah Binaan --</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>{s.namaSekolah}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Judul / Perihal *</label>
              <input
                type="text"
                required
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Contoh: Usulan pembaruan NIP atau permohonan penyesuaian wilayah"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Uraian Permohonan *</label>
              <textarea
                rows={3}
                required
                value={pesan}
                onChange={(e) => setPesan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Mengirim...' : 'Kirim Permohonan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* List of requests */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          {isAdmin ? `Daftar Permohonan Masuk (${items.length})` : `Riwayat Permohonan Saya (${items.length})`}
        </h3>
        {items.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <MessageSquarePlus className="w-9 h-9 text-slate-300 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-slate-700">Belum ada permohonan</p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                      <span>{item.jenis === 'koreksi_profil' ? 'Koreksi Profil' : 'Perubahan Pembagian'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.userNama}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(item.createdAt, true)}</span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">{item.judul}</h4>
                    {item.namaSekolah && (
                      <p className="text-xs text-slate-600 mt-0.5">Sekolah terkait: {item.namaSekolah}</p>
                    )}
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      item.status === 'disetujui'
                        ? 'text-emerald-700'
                        : item.status === 'ditolak'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {item.status === 'disetujui' ? 'Disetujui' : item.status === 'ditolak' ? 'Ditolak' : 'Menunggu'}
                  </span>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed mb-3">{item.pesan}</p>
                {item.tanggapanAdmin && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 mb-3">
                    <span className="font-semibold text-slate-900">Tanggapan Administrator: </span>
                    {item.tanggapanAdmin}
                  </div>
                )}
                {isAdmin && item.status === 'menunggu' && (
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveItem(item);
                        setResponseStatus('disetujui');
                        setTanggapan('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Setujui
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveItem(item);
                        setResponseStatus('ditolak');
                        setTanggapan('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-300 hover:bg-red-50 rounded-lg"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Tolak
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Admin Response Modal */}
      {activeItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900 mb-1">
              {responseStatus === 'disetujui' ? 'Setujui Permohonan' : 'Tolak Permohonan'}
            </h3>
            <p className="text-xs text-slate-600 mb-3">{activeItem.judul}</p>
            <textarea
              rows={3}
              value={tanggapan}
              onChange={(e) => setTanggapan(e.target.value)}
              placeholder="Tuliskan tanggapan atau tindak lanjut administrator..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActiveItem(null)} className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg">
                Batal
              </button>
              <button
                type="button"
                disabled={responding}
                onClick={handleRespond}
                className={`px-4 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-60 ${
                  responseStatus === 'disetujui' ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {responding ? 'Menyimpan...' : 'Kirim Tanggapan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
