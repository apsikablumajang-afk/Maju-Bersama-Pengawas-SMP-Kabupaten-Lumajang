import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Printer,
  Package,
  FileBadge,
} from 'lucide-react';
import {
  KECAMATAN_LUMAJANG,
  formatTimestamp,
  type PembagianSekolah,
  type Pengawas,
  type RiwayatPembagian,
  type Sekolah,
  type UserProfile,
} from '../types';
import {
  exportFullPackageExcel,
  exportGenericExcel,
  exportGenericPDF,
  exportSekolahExcel,
  exportSekolahPDF,
  exportSuratPenetapanPDF,
} from '../lib/exportUtils';

type ReportKey =
  | 'binaan_pengawas'
  | 'jumlah_pengawas'
  | 'kecamatan'
  | 'negeri_swasta'
  | 'belum_dibina'
  | 'periode'
  | 'riwayat';

interface LaporanPageProps {
  profile: UserProfile;
  schools: Sekolah[];
  pengawasList: Pengawas[];
  assignments: PembagianSekolah[];
  riwayat: RiwayatPembagian[];
  activePeriode: string;
}

const ADMIN_REPORTS: { key: ReportKey; label: string }[] = [
  { key: 'binaan_pengawas', label: 'Binaan per Pengawas' },
  { key: 'jumlah_pengawas', label: 'Jumlah per Pengawas' },
  { key: 'kecamatan', label: 'Rekap Kecamatan' },
  { key: 'negeri_swasta', label: 'Negeri & Swasta' },
  { key: 'belum_dibina', label: 'Belum Dibina' },
  { key: 'periode', label: 'Rekap Periode' },
  { key: 'riwayat', label: 'Riwayat Perubahan' },
];

export function LaporanPage({
  profile,
  schools,
  pengawasList,
  assignments,
  riwayat,
  activePeriode,
}: LaporanPageProps) {
  const isAdmin = profile.role === 'super_admin';
  const [report, setReport] = useState<ReportKey>('binaan_pengawas');
  const [filterKec, setFilterKec] = useState('');

  const filteredSchools = useMemo(
    () => (filterKec ? schools.filter((s) => s.kecamatan === filterKec) : schools),
    [schools, filterKec],
  );

  const reportData = useMemo(() => {
    if (report === 'binaan_pengawas') {
      const headers = ['No', 'Pengawas Binaan', 'NPSN', 'Nama Sekolah', 'Status', 'Kecamatan', 'Periode'];
      const rows = filteredSchools
        .filter((s) => s.assignedPengawasNama)
        .sort((a, b) => a.assignedPengawasNama.localeCompare(b.assignedPengawasNama))
        .map((s, i) => [
          i + 1,
          s.assignedPengawasNama,
          s.npsn,
          s.namaSekolah,
          s.statusSekolah,
          s.kecamatan,
          s.assignedPeriode || activePeriode,
        ]);
      return { title: 'Rekap Sekolah Binaan per Pengawas', headers, rows };
    }
    if (report === 'jumlah_pengawas') {
      const headers = ['No', 'Nama Pengawas', 'NIP', 'Negeri', 'Swasta', 'Total Binaan'];
      const rows = pengawasList.map((p, i) => {
        const assigned = filteredSchools.filter((s) => s.assignedPengawasId === p.id);
        const negeri = assigned.filter((s) => s.statusSekolah === 'Negeri').length;
        const swasta = assigned.filter((s) => s.statusSekolah === 'Swasta').length;
        return [i + 1, p.nama, p.nip, negeri, swasta, assigned.length];
      });
      return { title: 'Rekap Jumlah Sekolah per Pengawas', headers, rows };
    }
    if (report === 'kecamatan') {
      const headers = ['No', 'Kecamatan', 'Negeri', 'Swasta', 'Sudah Dibina', 'Belum Dibina', 'Total'];
      const list = filterKec ? [filterKec] : [...KECAMATAN_LUMAJANG];
      const rows = list.map((k, i) => {
        const items = schools.filter((s) => s.kecamatan === k);
        const negeri = items.filter((s) => s.statusSekolah === 'Negeri').length;
        const swasta = items.filter((s) => s.statusSekolah === 'Swasta').length;
        const sudah = items.filter((s) => s.statusBinaan === 'Sudah Dibina').length;
        return [i + 1, k, negeri, swasta, sudah, items.length - sudah, items.length];
      });
      return { title: 'Rekap Sekolah Berdasarkan Kecamatan', headers, rows };
    }
    if (report === 'negeri_swasta') {
      const negeri = filteredSchools.filter((s) => s.statusSekolah === 'Negeri');
      const swasta = filteredSchools.filter((s) => s.statusSekolah === 'Swasta');
      const headers = ['No', 'Kategori', 'Jumlah Sekolah', 'Sudah Dibina', 'Belum Dibina', 'Total Siswa'];
      const rows = [
        [
          1,
          'SMP Negeri',
          negeri.length,
          negeri.filter((s) => s.statusBinaan === 'Sudah Dibina').length,
          negeri.filter((s) => s.statusBinaan === 'Belum Dibina').length,
          negeri.reduce((a, b) => a + (b.jumlahSiswa || 0), 0),
        ],
        [
          2,
          'SMP Swasta',
          swasta.length,
          swasta.filter((s) => s.statusBinaan === 'Sudah Dibina').length,
          swasta.filter((s) => s.statusBinaan === 'Belum Dibina').length,
          swasta.reduce((a, b) => a + (b.jumlahSiswa || 0), 0),
        ],
      ];
      return { title: 'Rekap Sekolah Negeri dan Swasta', headers, rows };
    }
    if (report === 'belum_dibina') {
      const headers = ['No', 'NPSN', 'Nama Sekolah', 'Status', 'Kecamatan', 'Kepala Sekolah'];
      const rows = filteredSchools
        .filter((s) => s.statusBinaan === 'Belum Dibina')
        .map((s, i) => [i + 1, s.npsn, s.namaSekolah, s.statusSekolah, s.kecamatan, s.namaKepalaSekolah || '-']);
      return { title: 'Daftar Sekolah Belum Memiliki Pengawas', headers, rows };
    }
    if (report === 'periode') {
      const headers = ['No', 'Periode', 'Sekolah', 'Kecamatan', 'Pengawas', 'Tgl Mulai', 'Tgl Selesai', 'Status'];
      const rows = assignments.map((a, i) => [
        i + 1,
        a.periode,
        a.namaSekolah,
        a.kecamatan,
        a.pengawasNama,
        a.tanggalMulai,
        a.tanggalSelesai || '-',
        a.status === 'aktif' ? 'Aktif' : 'Arsip',
      ]);
      return { title: 'Rekap Pembagian Sekolah per Periode', headers, rows };
    }
    const headers = ['No', 'Waktu', 'Sekolah', 'Periode', 'Pengawas Lama', 'Pengawas Baru', 'Alasan', 'Oleh'];
    const rows = riwayat.map((r, i) => [
      i + 1,
      formatTimestamp(r.tanggalPerubahan, true),
      r.namaSekolah,
      r.periode,
      r.pengawasLamaNama || '-',
      r.pengawasBaruNama || '-',
      r.alasanPerubahan || '-',
      r.userNama,
    ]);
    return { title: 'Riwayat Perubahan Pembagian Sekolah Binaan', headers, rows };
  }, [report, filteredSchools, pengawasList, schools, filterKec, assignments, riwayat, activePeriode]);

  const handleExportExcel = () => {
    const objRows = reportData.rows.map((r) => {
      const obj: Record<string, string | number> = {};
      reportData.headers.forEach((h, i) => {
        obj[h] = r[i];
      });
      return obj;
    });
    exportGenericExcel(objRows, report, `${report}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportPDF = () => {
    exportGenericPDF(
      reportData.title,
      `Periode ${activePeriode}${filterKec ? ` · Kecamatan ${filterKec}` : ' · Kabupaten Lumajang'}`,
      reportData.headers,
      reportData.rows,
      `${report}-${new Date().toISOString().slice(0, 10)}.pdf`,
    );
  };

  // Pengawas Download View
  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-lg font-bold text-slate-900 mb-1">Unduh Daftar Sekolah Binaan</h2>
          <p className="text-sm text-slate-600 mb-5">
            Unduh rekap resmi daftar sekolah binaan Anda ({schools.length} sekolah) dalam format Excel atau PDF kedinasan.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => exportSekolahExcel(schools, `sekolah-binaan-${profile.nip || 'pengawas'}.xlsx`)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Unduh Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() =>
                exportSekolahPDF(
                  schools,
                  'Daftar Sekolah Binaan Pengawas SMP',
                  `${profile.fullName} · NIP ${profile.nip || '-'} · Periode ${activePeriode}`,
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg"
            >
              <FileText className="w-4 h-4" />
              Unduh PDF Resmi
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <Printer className="w-4 h-4" />
              Cetak
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">No</th>
                <th className="px-4 py-3">NPSN</th>
                <th className="px-4 py-3">Nama Sekolah</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Kecamatan</th>
                <th className="px-4 py-3">Kepala Sekolah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schools.map((s, idx) => (
                <tr key={s.id}>
                  <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">{idx + 1}</td>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{s.npsn}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{s.namaSekolah}</td>
                  <td className="px-4 py-2.5 text-xs">{s.statusSekolah}</td>
                  <td className="px-4 py-2.5 text-xs">{s.kecamatan}</td>
                  <td className="px-4 py-2.5 text-xs">{s.namaKepalaSekolah || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Super Admin Reporting Suite
  return (
    <div className="space-y-5">
      {/* Quick official documents */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-base font-bold text-slate-900">Laporan & Dokumen Kedinasan</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ekspor seluruh laporan resmi Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportSuratPenetapanPDF(pengawasList, schools, activePeriode)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg whitespace-nowrap"
          >
            <FileBadge className="w-4 h-4" />
            Cetak Lampiran SK (PDF)
          </button>
          <button
            type="button"
            onClick={() => exportFullPackageExcel(schools, pengawasList, assignments, riwayat, activePeriode)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
          >
            <Package className="w-4 h-4" />
            Paket Semua Data (Excel)
          </button>
        </div>
      </div>

      {/* Report tabs */}
      <div className="flex flex-wrap gap-1.5 no-print">
        {ADMIN_REPORTS.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setReport(r.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              report === r.key
                ? 'bg-navy-900 text-white border-navy-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Report toolbar + table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-semibold text-slate-900">{reportData.title}</h3>
            {report !== 'periode' && report !== 'riwayat' && (
              <select
                value={filterKec}
                onChange={(e) => setFilterKec(e.target.value)}
                className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Semua Kecamatan</option>
                {KECAMATAN_LUMAJANG.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              Excel
            </button>
            <button
              type="button"
              onClick={handleExportPDF}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <FileText className="w-3.5 h-3.5 text-red-700" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
          </div>
        </div>

        {/* Official print header (visible only when printing) */}
        <div className="print-only text-center py-4 border-b-2 border-navy-900 mb-4">
          <p className="text-sm font-bold">PEMERINTAH KABUPATEN LUMAJANG</p>
          <p className="text-base font-bold">DINAS PENDIDIKAN DAN KEBUDAYAAN</p>
          <p className="text-xs text-slate-600 mt-1">{reportData.title} · Periode {activePeriode}</p>
        </div>

        <div className="overflow-x-auto">
          {reportData.rows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada data untuk laporan ini.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                  {reportData.headers.map((h) => (
                    <th key={h} className="px-4 py-3 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`px-4 py-2.5 ${typeof cell === 'number' ? 'font-mono tabular-nums' : 'text-slate-700'}`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
