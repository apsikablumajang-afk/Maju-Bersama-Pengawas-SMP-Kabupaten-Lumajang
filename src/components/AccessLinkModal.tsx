import React, { useMemo, useState } from 'react';
import { Check, Copy, Link2, MessageSquare, ShieldCheck, X } from 'lucide-react';
import type { Pengawas } from '../types';

interface AccessLinkModalProps {
  open: boolean;
  onClose: () => void;
  targetPengawas?: Pengawas | null;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function getPengawasAccessUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}?akses=pengawas`;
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
  targetPengawas,
  onToast,
}: AccessLinkModalProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const accessUrl = useMemo(() => getPengawasAccessUrl(), []);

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
      onToast('success', 'Tautan Disalin', 'Tautan akses Pengawas Sekolah siap dibagikan.');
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full shadow-xl overflow-hidden">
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
                {targetPengawas ? `Undangan khusus untuk ${targetPengawas.nama}` : 'Tautan resmi portal bagi Pengguna / Pengawas'}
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
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tautan Portal Pengawas
            </label>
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
              Tautan ini mengarahkan pengguna langsung ke halaman masuk Pengawas Sekolah. Keamanan tetap terjaga karena setiap pengawas wajib masuk dengan akun Google terverifikasi dan disetujui oleh Super Admin.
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
