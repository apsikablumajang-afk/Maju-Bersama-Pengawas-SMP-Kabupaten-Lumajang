import React, { useState } from 'react';
import {
  Megaphone,
  Plus,
  Pencil,
  Trash2,
  X,
  Link2,
  ExternalLink,
  Copy,
  Check,
} from 'lucide-react';
import type {
  AnnouncementStatus,
  Pengawas,
  Pengumuman,
  PengumumanLink,
  UserProfile,
} from '../types';
import {
  deletePengumuman,
  MAX_PENGUMUMAN_LINKS,
  savePengumuman,
} from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';

interface PengumumanPageProps {
  profile: UserProfile;
  items: Pengumuman[];
  pengawasList: Pengawas[];
  activePeriodId: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>'"]+)/g;

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getLinkFallbackLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'Buka Tautan';
  }
}

function renderTextWithLinks(text: string): React.ReactNode {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, idx) => {
    if (!/^https?:\/\//i.test(part)) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    const trailingMatch = part.match(/[.,;:!?)]+$/);
    const trailing = trailingMatch ? trailingMatch[0] : '';
    const cleanUrl = trailing ? part.slice(0, -trailing.length) : part;
    if (!isSafeHttpUrl(cleanUrl)) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    return (
      <React.Fragment key={idx}>
        <a
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-700 hover:text-blue-900 underline underline-offset-2 break-all"
        >
          {cleanUrl}
        </a>
        {trailing}
      </React.Fragment>
    );
  });
}

export function PengumumanPage({
  profile,
  items,
  pengawasList,
  activePeriodId,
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
  const [tautanRows, setTautanRows] = useState<PengumumanLink[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Pengumuman | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const visibleItems = isAdmin ? items : items.filter((p) => p.status === 'dipublikasikan');

  const openAdd = () => {
    setEditing(null);
    setJudul('');
    setIsi('');
    setTanggalPublikasi(new Date().toISOString().slice(0, 10));
    setStatus('dipublikasikan');
    setTautanRows([]);
    setFormOpen(true);
  };

  const openEdit = (p: Pengumuman) => {
    setEditing(p);
    setJudul(p.judul);
    setIsi(p.isi);
    setTanggalPublikasi(p.tanggalPublikasi);
    setStatus(p.status);
    setTautanRows(
      Array.isArray(p.tautan) ? p.tautan.map((l) => ({ label: l.label || '', url: l.url || '' })) : [],
    );
    setFormOpen(true);
  };

  const addTautanRow = () => {
    if (tautanRows.length >= MAX_PENGUMUMAN_LINKS) return;
    setTautanRows((prev) => [...prev, { label: '', url: '' }]);
  };

  const updateTautanRow = (index: number, field: 'label' | 'url', value: string) => {
    setTautanRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  };

  const removeTautanRow = (index: number) => {
    setTautanRows((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCopyLink = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      onToast('success', 'Tautan Disalin', 'Alamat tautan berhasil disalin ke papan klip.');
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      onToast('warning', 'Tidak Dapat Menyalin', 'Silakan salin tautan secara manual.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (judul.trim().length < 2 || isi.trim().length < 2) {
      onToast('warning', 'Formulir Belum Lengkap', 'Judul dan isi pengumuman wajib diisi.');
      return;
    }

    const cleanedLinks: PengumumanLink[] = [];
    for (let i = 0; i < tautanRows.length; i++) {
      const label = tautanRows[i].label.trim();
      const url = tautanRows[i].url.trim();
      if (!label && !url) continue;
      if (!url) {
        onToast(
          'warning',
          'Alamat Tautan Kosong',
          `Lengkapi alamat URL untuk tautan baris ke-${i + 1} atau hapus baris tersebut.`,
        );
        return;
      }
      if (!isSafeHttpUrl(url)) {
        onToast(
          'warning',
          'Format Tautan Tidak Valid',
          'Alamat tautan harus diawali dengan https:// atau http://.',
        );
        return;
      }
      cleanedLinks.push({ label: label.slice(0, 120), url: url.slice(0, 1000) });
    }

    setSaving(true);
    try {
      await savePengumuman(
        profile,
        { id: editing?.id, judul, isi, tanggalPublikasi, status, tautan: cleanedLinks },
        pengawasList,
        activePeriodId,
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
      await deletePengumuman(profile, deleteTarget, activePeriodId);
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
          {visibleItems.map((p) => {
            const validLinks = (p.tautan || []).filter((l) => isSafeHttpUrl(l.url));
            return (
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
                        title="Edit pengumuman"
                        aria-label="Edit pengumuman"
                        className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        title="Hapus pengumuman"
                        aria-label="Hapus pengumuman"
                        className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
                <p className="text-sm text-slate-700 leading-relaxed mt-3 whitespace-pre-wrap break-words">
                  {renderTextWithLinks(p.isi)}
                </p>

                {validLinks.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Tautan Lampiran
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {validLinks.map((link, idx) => {
                        const key = `${p.id}-${idx}`;
                        const displayLabel = link.label?.trim() || getLinkFallbackLabel(link.url);
                        return (
                          <div
                            key={key}
                            className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Link2 className="w-4 h-4 text-blue-700 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  {displayLabel}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {link.url}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopyLink(key, link.url)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                              >
                                {copiedKey === key ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                    Disalin
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    Salin
                                  </>
                                )}
                              </button>
                              <a
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-md whitespace-nowrap"
                              >
                                Buka Tautan
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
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

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800">
                      Tautan / Link Lampiran (Opsional)
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Tambahkan hingga {MAX_PENGUMUMAN_LINKS} tautan dokumen atau formulir (diawali https://).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addTautanRow}
                    disabled={tautanRows.length >= MAX_PENGUMUMAN_LINKS}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg disabled:opacity-50 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Tautan
                  </button>
                </div>

                {tautanRows.length > 0 && (
                  <div className="space-y-2.5">
                    {tautanRows.map((row, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-600">
                            Tautan #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeTautanRow(idx)}
                            title="Hapus tautan"
                            aria-label={`Hapus tautan ${idx + 1}`}
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          maxLength={120}
                          value={row.label}
                          onChange={(e) => updateTautanRow(idx, 'label', e.target.value)}
                          placeholder="Label tautan (mis. SK Pembagian Tugas SMP)"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <input
                          type="url"
                          maxLength={1000}
                          value={row.url}
                          onChange={(e) => updateTautanRow(idx, 'url', e.target.value)}
                          placeholder="https://docs.google.com/..."
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    ))}
                  </div>
                )}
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
