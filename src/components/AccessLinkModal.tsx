import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Link2,
  MessageSquare,
  RotateCcw,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Pengawas, UserProfile } from '../types';
import { fetchPortalUrl, savePortalUrl } from '../lib/dataService';
import { extractFriendlyError } from '../lib/firebase';

interface AccessLinkModalProps {
  open: boolean;
  onClose: () => void;
  profile?: UserProfile | null;
  targetPengawas?: Pengawas | null;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

/**
 * Convert private owner development origin (ais-dev-*) to shareable origin (ais-pre-*)
 * so external Pengawas Sekolah users do not get redirected to a 404 page.
 */
export function resolveShareableBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  let origin = window.location.origin;
  if (/^https:\/\/ais-dev-/i.test(origin)) {
    origin = origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  }
  const cleanPath = window.location.pathname.replace(/\/+$/, '');
  return `${origin}${cleanPath}`.replace(/\/+$/, '');
}

export function buildPengawasAccessUrl(baseUrl: string): string {
  const clean = (baseUrl || resolveShareableBaseUrl()).trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    parsed.searchParams.set('akses', 'pengawas');
    return parsed.toString();
  } catch {
    const stripped = clean.replace(/\/+$/, '');
    return `${stripped}${stripped.includes('?') ? '&' : '?'}akses=pengawas`;
  }
}

export function isPrivateDevUrl(url: string): boolean {
  return /^https?:\/\/ais-dev-/i.test(url.trim());
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function AccessLinkModal({
  open,
  onClose,
  profile,
  targetPengawas,
  onToast,
}: AccessLinkModalProps) {
  const isAdmin = profile?.role === 'super_admin';
  const defaultBaseUrl = useMemo(() => resolveShareableBaseUrl(), []);

  const [savedBaseUrl, setSavedBaseUrl] = useState('');
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [savingUrl, setSavingUrl] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetchPortalUrl().then((val) => {
      if (!active) return;
      // Ignore any previously saved private dev URL
      const safeSaved = val && !isPrivateDevUrl(val) ? val : '';
      setSavedBaseUrl(safeSaved);
      setUrlDraft(safeSaved || defaultBaseUrl);
    });
    return () => {
      active = false;
    };
  }, [open, defaultBaseUrl]);

  const effectiveBaseUrl = savedBaseUrl || defaultBaseUrl;
  const accessUrl = useMemo(
    () => buildPengawasAccessUrl(effectiveBaseUrl),
    [effectiveBaseUrl],
  );
  const draftIsDev = isPrivateDevUrl(urlDraft);

  const inviteMessage = useMemo(() => {
    const greeting = targetPengawas
      ? `Yth. Bapak/Ibu ${targetPengawas.nama}${targetPengawas.nip ? ` (NIP. ${targetPengawas.nip})` : ''},`
      : 'Yth. Bapak/Ibu Pengawas Sekolah SMP Kabupaten Lumajang,';
    const emailHint = targetPengawas?.email
      ? `\nGunakan akun Google (${targetPengawas.email}) saat masuk.`
      : '\nGunakan akun Google aktif Anda saat masuk.';

    return [
      greeting,
      '',
      'Berikut tautan akses resmi Portal Wilayah Pengawasan SMP Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang:',
      accessUrl,
      emailHint,
      '',
      'Setelah masuk dan melengkapi pendaftaran, mohon menunggu persetujuan Administrator Utama sebelum akses penuh diaktifkan.',
      '',
      'Terima kasih.',
    ].join('\n');
  }, [accessUrl, targetPengawas]);

  if (!open) return null;

  const handleCopyUrl = async () => {
    const ok = await copyTextSafe(accessUrl);
    if (ok) {
      setCopiedUrl(true);
      onToast('success', 'Tautan Disalin', 'Tautan akses bersama siap dibagikan kepada Pengawas Sekolah.');
      setTimeout(() => setCopiedUrl(false), 2000);
    } else {
      onToast('error', 'Gagal Menyalin', 'Salin tautan secara manual dari kolom yang tersedia.');
    }
  };

  const handleCopyMessage = async () => {
    const ok = await copyTextSafe(inviteMessage);
    if (ok) {
      setCopiedMsg(true);
      onToast('success', 'Pesan Undangan Disalin', 'Pesan siap ditempel ke WhatsApp atau Email.');
      setTimeout(() => setCopiedMsg(false), 2000);
    } else {
      onToast('error', 'Gagal Menyalin', 'Salin pesan secara manual dari kotak teks.');
    }
  };

  const handleSaveBaseUrl = async () => {
    if (!profile) return;
    let candidate = urlDraft.trim();
    if (!candidate) {
      onToast('warning', 'Alamat Kosong', 'Masukkan alamat tautan portal yang valid.');
      return;
    }
    if (isPrivateDevUrl(candidate)) {
      candidate = candidate.replace(/^https?:\/\/ais-dev-/i, 'https://ais-pre-');
      setUrlDraft(candidate);
      onToast(
        'info',
        'Dikonversi ke Tautan Berbagi',
        'Alamat pengembangan pribadi otomatis diubah ke tautan berbagi publik.',
      );
    }
    if (!/^https?:\/\//i.test(candidate)) {
      onToast('warning', 'Format Tidak Valid', 'Alamat tautan harus diawali dengan https://');
      return;
    }
    setSavingUrl(true);
    try {
      const stored = await savePortalUrl(profile, candidate);
      setSavedBaseUrl(stored);
      setUrlDraft(stored);
      setEditingUrl(false);
      onToast('success', 'Tautan Diperbarui', 'Tautan resmi portal pengawas telah disimpan.');
    } catch (err) {
      onToast('error', 'Gagal Menyimpan Tautan', extractFriendlyError(err));
    } finally {
      setSavingUrl(false);
    }
  };

  const handleResetDefault = async () => {
    if (!profile) return;
    setSavingUrl(true);
    try {
      await savePortalUrl(profile, '');
      setSavedBaseUrl('');
      setUrlDraft(defaultBaseUrl);
      setEditingUrl(false);
      onToast('info', 'Tautan Direset', 'Menggunakan tautan berbagi bawaan portal.');
    } catch (err) {
      onToast('error', 'Gagal Mereset Tautan', extractFriendlyError(err));
    } finally {
      setSavingUrl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-navy-900 text-white flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 truncate">
                Tautan Akses Pengawas Sekolah
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {targetPengawas ? `Undangan khusus untuk ${targetPengawas.nama}` : 'Tautan berbagi resmi bagi Pengguna / Pengawas'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Tautan Portal Bersama (Dapat Diakses Pengguna Lain)
              </label>
              {isAdmin && !editingUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setUrlDraft(savedBaseUrl || defaultBaseUrl);
                    setEditingUrl(true);
                  }}
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                >
                  Ubah Alamat Publish
                </button>
              )}
            </div>

            {!editingUrl ? (
              <div className="flex items-stretch gap-2">
                <input
                  type="text"
                  readOnly
                  value={accessUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUrl ? 'Tersalin' : 'Salin Tautan'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <label className="block text-[11px] font-medium text-slate-600">
                  Masukkan alamat hasil Share / Publish aplikasi (atau biarkan default berbagi):
                </label>
                <input
                  type="url"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {draftIsDev && (
                  <p className="text-[11px] text-amber-800">
                    Alamat <span className="font-mono">ais-dev-</span> hanya bisa dibuka oleh pemilik aplikasi. Saat disimpan akan otomatis diubah ke alamat berbagi (<span className="font-mono">ais-pre-</span>).
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingUrl}
                    onClick={handleResetDefault}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Gunakan Link Bawaan
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingUrl(false)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={savingUrl}
                      onClick={handleSaveBaseUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingUrl ? 'Menyimpan...' : 'Simpan'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900 leading-relaxed">
              Tautan kini otomatis memakai alamat berbagi publik (bukan tautan pengembangan pribadi yang menyebabkan error 404). Pastikan Anda juga sudah mengaktifkan akses <strong>Share</strong> atau <strong>Publish</strong> aplikasi agar akun Google pengawas lain dapat membukanya.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                Template Pesan Undangan
              </label>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
              >
                {copiedMsg ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedMsg ? 'Pesan Tersalin' : 'Salin Pesan'}
              </button>
            </div>
            <textarea
              readOnly
              rows={6}
              value={inviteMessage}
              className="w-full px-3 py-2.5 text-xs leading-relaxed bg-slate-50 border border-slate-300 rounded-lg text-slate-700 resize-none focus:outline-none"
            />
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3.5 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <p className="text-xs text-blue-900 leading-relaxed">
              Setiap pengawas tetap wajib masuk menggunakan akun Google terverifikasi dan disetujui oleh Super Admin sebelum dapat melihat dan memperbarui data sekolah binaannya.
            </p>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
