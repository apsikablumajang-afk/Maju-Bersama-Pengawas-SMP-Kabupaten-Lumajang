import React, { useMemo, useState } from 'react';
import { History, Search, Eye, X } from 'lucide-react';
import { formatTimestamp, type AuditLog } from '../types';

interface AuditLogPageProps {
  logs: AuditLog[];
}

export function AuditLogPage({ logs }: AuditLogPageProps) {
  const [search, setSearch] = useState('');
  const [filterTable, setFilterTable] = useState('');
  const [selected, setSelected] = useState<AuditLog | null>(null);

  const tables = useMemo(
    () => Array.from(new Set(logs.map((l) => l.tabelData))).sort(),
    [logs],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (filterTable && l.tabelData !== filterTable) return false;
      if (
        q &&
        !l.aktivitas.toLowerCase().includes(q) &&
        !l.userNama.toLowerCase().includes(q) &&
        !l.userEmail.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, search, filterTable]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Riwayat & Audit Aktivitas Pengguna</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Seluruh aktivitas penting tercatat secara permanen dan hanya dapat diakses oleh Administrator Utama.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari pengguna atau aktivitas..."
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={filterTable}
          onChange={(e) => setFilterTable(e.target.value)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
        >
          <option value="">Semua Modul Data</option>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <History className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-700">Belum ada aktivitas tercatat</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Pengguna</th>
                  <th className="px-4 py-3">Aktivitas</th>
                  <th className="px-4 py-3">Modul</th>
                  <th className="px-4 py-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap font-mono">
                      {formatTimestamp(l.createdAt, true)}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{l.userNama}</p>
                      <p className="text-[11px] text-slate-500">{l.userEmail}</p>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{l.aktivitas}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{l.tabelData}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(l)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 rounded"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Lihat
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">{selected.aktivitas}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selected.userNama} · {formatTimestamp(selected.createdAt, true)}
                </p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <p className="font-semibold text-slate-700 mb-1">Data Sebelum Perubahan</p>
                <pre className="bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto font-mono text-[11px] text-slate-700 whitespace-pre-wrap break-all">
                  {selected.dataSebelum || '(Tidak ada)'}
                </pre>
              </div>
              <div>
                <p className="font-semibold text-slate-700 mb-1">Data Sesudah Perubahan</p>
                <pre className="bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto font-mono text-[11px] text-slate-700 whitespace-pre-wrap break-all">
                  {selected.dataSesudah || '(Tidak ada)'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
