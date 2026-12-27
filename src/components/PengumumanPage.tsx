import React, { useState } from 'react';
import { Megaphone, Plus, Pencil, Trash2, X } from 'lucide-react';
import type {
  AnnouncementStatus,
  Pengawas,
  Pengumuman,
  UserProfile,
} from '../types';
import { deletePengumuman, savePengumuman } from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';

interface PengumumanPageProps {
  profile: UserProfile;
  items: Pengumuman[];
  pengawasList: Pengawas[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function PengumumanPage({
  profile,
  items,
  pengawasList,
  onRefresh,
  onToast,
}: PengumumanPageProps) {
  const isAdmin = profile.role === 'super_admin';
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Pengumuman | null>(null);
  const [judul, setJudul] = useState('');
  const [isi, setIsi] = useState('');
  const [tanggalPublikasi, setTanggalPublikasi] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<AnnouncementStatus>('dipublikasikan');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Pengumuman | null>(null);
  const [deleting, setDeleting] = useState(false);

  const visibleItems = isAdmin ? items : items.filter((p) => p.status === 'dipublikasikan');

  const openAdd = () => {
    setEditing(null);
    setJudul('');
    setIsi('');
    setTanggalPublikasi(new Date().toISOString().slice(0, 10));
    setStatus('dipublikasikan');
    setFormOpen(true);
  };

  const openEdit = (p: Pengumuman) => {
    setEditing(p);
    setJudul(p.judul);
    setIsi(p.isi);
    setTanggalPublikasi(p.tanggalPublikasi);
    setStatus(p.status);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (judul.trim().length < 2 || isi.trim().length < 2) {
      onToast('warning', 'Formulir Belum Lengkap', 'Judul dan isi pengumuman wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await savePengumuman(
        profile,
        { id: editing?.id, judul, isi, tanggalPublikasi, status },
        pengawasList,
      );
      setFormOpen(false);
      await onRefresh();
      onToast('success', editing ? 'Pengumuman Diperbarui' : 'Pengumuman Disimpan', judul);
    } catch (err) {
      onToast('error', 'Gagal Menyimpan', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deletePengumuman(profile, deleteTarget);
      setDeleteTarget(null);
      await onRefresh();
      onToast('success', 'Pengumuman Dihapus', deleteTarget.judul);
    } catch (err) {
      onToast('error', 'Gagal Menghapus', extractFriendlyError(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Pengumuman Resmi</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Informasi resmi dari Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            Buat Pengumuman
          </button>
        )}
      </div>

      {visibleItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Megaphone className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-900 mb-1">Belum Ada Pengumuman</p>
          <p className="text-xs text-slate-500">
            Pengumuman resmi yang dipublikasikan akan tampil di halaman ini.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleItems.map((p) => (
            <article key={p.id} className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                    <span>{p.tanggalPublikasi}</span>
                    <span aria-hidden="true">·</span>
                    <span>Oleh {p.pembuatNama}</span>
                    {isAdmin && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${
                            p.status === 'dipublikasikan'
                              ? 'text-emerald-700'
                              : p.status === 'draft'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {p.status === 'dipublikasikan'
                            ? 'Dipublikasikan'
                            : p.status === 'draft'
                              ? 'Draf'
                              : 'Arsip'}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{p.judul}</h3>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <p className="text-sm text-slate-700 leading-relaxed mt-3 whitespace-pre-wrap">
                {p.isi}
              </p>
            </article>
          ))}
        </div>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Judul Pengumuman *</label>
                <input
                  type="text"
                  required
                  value={judul}
                  onChange={(e) => setJudul(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Publikasi</label>
                  <input
                    type="date"
                    required
                    value={tanggalPublikasi}
                    onChange={(e) => setTanggalPublikasi(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as AnnouncementStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="dipublikasikan">Dipublikasikan</option>
                    <option value="draft">Draf</option>
                    <option value="arsip">Arsip</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Isi Pengumuman *</label>
                <textarea
                  rows={5}
                  required
                  value={isi}
                  onChange={(e) => setIsi(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg">
                  Batal
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60">
                  {saving ? 'Menyimpan...' : 'Simpan Pengumuman'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Pengumuman?"
        description={`Pengumuman "${deleteTarget?.judul}" akan dihapus permanen.`}
        confirmLabel="Ya, Hapus"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
