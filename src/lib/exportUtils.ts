import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatTimestamp,
  type PembagianSekolah,
  type Pengawas,
  type RiwayatPembagian,
  type Sekolah,
} from '../types';
import type { PengawasInput, SekolahInput } from './dataService';

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------
function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function drawOfficialHeader(doc: jsPDF, title: string, subtitle?: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(12, 35, 64);
  doc.text('PEMERINTAH KABUPATEN LUMAJANG', pageWidth / 2, 16, { align: 'center' });

  doc.setFontSize(13);
  doc.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', pageWidth / 2, 22, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Portal Pembagian Wilayah Pengawasan Sekolah Jenjang SMP · Kabupaten Lumajang, Jawa Timur',
    pageWidth / 2,
    27,
    { align: 'center' },
  );

  doc.setDrawColor(12, 35, 64);
  doc.setLineWidth(0.8);
  doc.line(14, 31, pageWidth - 14, 31);
  doc.setLineWidth(0.25);
  doc.line(14, 32.5, pageWidth - 14, 32.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(title.toUpperCase(), pageWidth / 2, 41, { align: 'center' });

  let startY = 47;
  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(subtitle, pageWidth / 2, 46, { align: 'center' });
    startY = 52;
  }
  return startY;
}

function drawFooterPages(doc: jsPDF) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const printDate = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Dicetak dari Portal Wilayah Pengawasan SMP Kab. Lumajang pada ${printDate}`,
      14,
      pageHeight - 8,
    );
    doc.text(`Halaman ${i} dari ${pageCount}`, pageWidth - 14, pageHeight - 8, {
      align: 'right',
    });
  }
}

// ------------------------------------------------------------------
// Excel Exports
// ------------------------------------------------------------------
export function exportSekolahExcel(schools: Sekolah[], filename = `data-sekolah-smp-lumajang-${todayStamp()}.xlsx`) {
  const rows = schools.map((s, idx) => ({
    No: idx + 1,
    NPSN: s.npsn,
    'Nama Sekolah': s.namaSekolah,
    Status: s.statusSekolah,
    Alamat: s.alamat,
    'Desa/Kelurahan': s.desa,
    Kecamatan: s.kecamatan,
    'Kepala Sekolah': s.namaKepalaSekolah,
    'No. HP Kepala Sekolah': s.nomorHp,
    Email: s.email,
    'Jumlah Siswa': s.jumlahSiswa,
    'Status Binaan': s.statusBinaan,
    'Pengawas Binaan': s.assignedPengawasNama || '-',
    Periode: s.assignedPeriode || '-',
    Latitude: s.latitude ?? '',
    Longitude: s.longitude ?? '',
    Keterangan: s.keterangan,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Sekolah');
  XLSX.writeFile(wb, filename);
}

export function exportPengawasExcel(
  pengawasList: Pengawas[],
  countByPengawas: Map<string, number>,
  filename = `data-pengawas-smp-lumajang-${todayStamp()}.xlsx`,
) {
  const rows = pengawasList.map((p, idx) => ({
    No: idx + 1,
    'Nama Lengkap': p.nama,
    NIP: p.nip,
    'Pangkat/Golongan': p.pangkat,
    Jabatan: p.jabatan,
    Jenjang: p.jenjang,
    Email: p.email,
    'No. HP': p.nomorHp,
    'Status Akun': p.status,
    'Jumlah Sekolah Binaan': countByPengawas.get(p.id) || 0,
    'Kecamatan Wilayah Tugas': p.kecamatanTugas,
    Keterangan: p.keterangan,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Pengawas');
  XLSX.writeFile(wb, filename);
}

export function exportFullPackageExcel(
  schools: Sekolah[],
  pengawasList: Pengawas[],
  assignments: PembagianSekolah[],
  riwayat: RiwayatPembagian[],
  periode: string,
) {
  const countMap = new Map<string, number>();
  schools.forEach((s) => {
    if (s.assignedPengawasId) {
      countMap.set(s.assignedPengawasId, (countMap.get(s.assignedPengawasId) || 0) + 1);
    }
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      schools.map((s, i) => ({
        No: i + 1,
        NPSN: s.npsn,
        'Nama Sekolah': s.namaSekolah,
        Status: s.statusSekolah,
        Kecamatan: s.kecamatan,
        'Kepala Sekolah': s.namaKepalaSekolah,
        'Jumlah Siswa': s.jumlahSiswa,
        'Status Binaan': s.statusBinaan,
        'Pengawas Binaan': s.assignedPengawasNama || '-',
        Periode: s.assignedPeriode || '-',
      })),
    ),
    'Data Sekolah',
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      pengawasList.map((p, i) => ({
        No: i + 1,
        Nama: p.nama,
        NIP: p.nip,
        'Pangkat/Gol': p.pangkat,
        Jabatan: p.jabatan,
        'No. HP': p.nomorHp,
        Email: p.email,
        'Jml Binaan': countMap.get(p.id) || 0,
        Status: p.status,
      })),
    ),
    'Data Pengawas',
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      assignments.map((a, i) => ({
        No: i + 1,
        Periode: a.periode,
        NPSN: a.npsn,
        'Nama Sekolah': a.namaSekolah,
        Kecamatan: a.kecamatan,
        'Pengawas Binaan': a.pengawasNama,
        'Tgl Mulai': a.tanggalMulai,
        'Tgl Selesai': a.tanggalSelesai || '-',
        Status: a.status,
      })),
    ),
    'Pembagian Wilayah',
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      riwayat.map((r, i) => ({
        No: i + 1,
        Tanggal: formatTimestamp(r.tanggalPerubahan, true),
        Sekolah: r.namaSekolah,
        Periode: r.periode,
        'Pengawas Lama': r.pengawasLamaNama || '-',
        'Pengawas Baru': r.pengawasBaruNama || '-',
        Alasan: r.alasanPerubahan,
        Oleh: r.userNama,
      })),
    ),
    'Riwayat Perubahan',
  );

  XLSX.writeFile(wb, `paket-laporan-pengawasan-smp-${periode.replace('/', '-')}-${todayStamp()}.xlsx`);
}

export function exportGenericExcel(rows: Record<string, string | number>[], sheetName: string, filename: string) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
}

// ------------------------------------------------------------------
// Excel Import Templates & Parsers
// ------------------------------------------------------------------
export function downloadSekolahTemplate() {
  const sample = [
    {
      NPSN: '20521234',
      'Nama Sekolah': 'Contoh SMP Negeri (hapus baris ini sebelum upload)',
      Status: 'Negeri',
      Alamat: 'Jl. Raya Lumajang No. 1',
      Desa: 'Ditotrunan',
      Kecamatan: 'Lumajang',
      'Kepala Sekolah': 'Nama Kepala Sekolah',
      'No HP': '081234567890',
      Email: 'sekolah@example.sch.id',
      'Jumlah Siswa': 600,
      Latitude: '',
      Longitude: '',
      Keterangan: '',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Sekolah');
  XLSX.writeFile(wb, 'template-import-sekolah-smp-lumajang.xlsx');
}

export function downloadPengawasTemplate() {
  const sample = [
    {
      NIP: '197001011995011001',
      'Nama Lengkap': 'Contoh Nama Pengawas (hapus baris ini sebelum upload)',
      'Pangkat/Golongan': 'Pembina Tk. I (IV/b)',
      Jabatan: 'Pengawas Sekolah Ahli Madya',
      Jenjang: 'SMP',
      Email: 'pengawas@example.com',
      'No HP': '081234567890',
      'Kecamatan Tugas': 'Lumajang',
      Keterangan: '',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Pengawas');
  XLSX.writeFile(wb, 'template-import-pengawas-smp-lumajang.xlsx');
}

export function downloadPembagianTemplate() {
  const sample = [
    {
      NPSN: '20560593',
      'Nama Sekolah': 'Contoh SMP (opsional, untuk referensi)',
      'NIP Pengawas': '197204181998032006',
      'Nama Pengawas': 'Contoh Nama Pengawas (opsional jika NIP diisi)',
      'Tanggal Mulai': new Date().toISOString().slice(0, 10),
      'Tanggal Selesai': '',
      Keterangan: 'SK Pembagian Wilayah',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Pembagian');
  XLSX.writeFile(wb, 'template-import-pembagian-binaan-smp-lumajang.xlsx');
}

export interface ParsedSekolahRow extends SekolahInput {
  hasStatusValue?: boolean;
  coordInvalid?: boolean;
  rawLatitude?: string;
  rawLongitude?: string;
}

function getField(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const matched = Object.keys(row).find(
      (k) => k.trim().toLowerCase() === key.toLowerCase(),
    );
    if (matched && row[matched] !== undefined && row[matched] !== null) {
      return String(row[matched]).trim();
    }
  }
  return '';
}

function cleanExcelNpsn(raw: string): string {
  const trimmed = raw.replace(/['\u200B-\u200D\uFEFF]/g, '').trim();
  const withoutTrailingZero = trimmed.replace(/\.0+$/, '');
  return withoutTrailingZero.replace(/\s+/g, '');
}

function parseExcelCount(raw: string): number {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  // Handle Indonesian thousands separator (e.g. "1.200") or comma separator ("1,200")
  if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    return Math.max(0, Math.min(50000, parseInt(cleaned.replace(/\./g, ''), 10) || 0));
  }
  if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
    return Math.max(0, Math.min(50000, parseInt(cleaned.replace(/,/g, ''), 10) || 0));
  }
  const normalized = cleaned.replace(/,/g, '.');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(50000, Math.round(num));
}

function parseExcelCoord(
  raw: string,
  kind: 'lat' | 'lng',
): { value: number | null; invalid: boolean } {
  const cleaned = raw.replace(/[\u00A0\u200B-\u200D\uFEFF°]/g, '').trim();
  if (!cleaned || cleaned === '-') return { value: null, invalid: false };
  // Convert Indonesian decimal comma (e.g. "-8,1512") to dot when no dot is present
  const normalized =
    cleaned.includes(',') && !cleaned.includes('.')
      ? cleaned.replace(',', '.')
      : cleaned;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return { value: null, invalid: true };
  const inRange = kind === 'lat' ? num >= -90 && num <= 90 : num >= -180 && num <= 180;
  if (!inRange) return { value: null, invalid: true };
  return { value: num, invalid: false };
}

export async function parseSekolahExcel(file: File): Promise<ParsedSekolahRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

  return json
    .map((row) => {
      const latRaw = getField(row, ['latitude', 'lat', 'lintang']);
      const lngRaw = getField(row, ['longitude', 'lng', 'lon', 'bujur']);
      const parsedLat = parseExcelCoord(latRaw, 'lat');
      const parsedLng = parseExcelCoord(lngRaw, 'lng');
      const statusRaw = getField(row, ['status', 'status sekolah', 'negeri/swasta']).toLowerCase();
      const hasStatusValue = statusRaw.includes('swasta') || statusRaw.includes('negeri');
      const hasPartialCoord =
        (parsedLat.value !== null && parsedLng.value === null && !parsedLng.invalid) ||
        (parsedLng.value !== null && parsedLat.value === null && !parsedLat.invalid);

      return {
        npsn: cleanExcelNpsn(getField(row, ['npsn'])),
        namaSekolah: getField(row, ['nama sekolah', 'nama_sekolah', 'sekolah', 'nama']),
        statusSekolah: (statusRaw.includes('swasta') ? 'Swasta' : 'Negeri') as 'Negeri' | 'Swasta',
        hasStatusValue,
        alamat: getField(row, ['alamat']),
        desa: getField(row, ['desa', 'desa/kelurahan', 'kelurahan']),
        kecamatan: getField(row, ['kecamatan']),
        namaKepalaSekolah: getField(row, ['kepala sekolah', 'nama kepala sekolah', 'kepsek']),
        nomorHp: getField(row, [
          'no hp',
          'no. hp',
          'no. hp kepala sekolah',
          'no hp kepala sekolah',
          'nomor hp',
          'telepon',
          'hp',
        ]),
        email: getField(row, ['email', 'email sekolah']),
        jumlahSiswa: parseExcelCount(
          getField(row, ['jumlah siswa', 'jumlah peserta didik', 'siswa']),
        ),
        latitude: parsedLat.value,
        longitude: parsedLng.value,
        rawLatitude: latRaw || undefined,
        rawLongitude: lngRaw || undefined,
        coordInvalid: parsedLat.invalid || parsedLng.invalid || hasPartialCoord,
        keterangan: getField(row, ['keterangan', 'catatan']),
      };
    })
    .filter((r) => r.npsn || r.namaSekolah);
}

export async function parsePengawasExcel(file: File): Promise<PengawasInput[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

  return json
    .map((row) => ({
      nip: getField(row, ['nip']),
      nama: getField(row, ['nama lengkap', 'nama', 'nama pengawas']),
      pangkat: getField(row, ['pangkat/golongan', 'pangkat', 'golongan']),
      jabatan: getField(row, ['jabatan', 'jabatan pengawas']) || 'Pengawas Sekolah Ahli Madya',
      jenjang: getField(row, ['jenjang']) || 'SMP',
      email: getField(row, ['email']),
      nomorHp: getField(row, ['no hp', 'no. hp', 'nomor hp', 'wa', 'whatsapp']),
      kecamatanTugas: getField(row, ['kecamatan tugas', 'kecamatan', 'wilayah tugas']),
      status: 'active' as const,
      keterangan: getField(row, ['keterangan']),
    }))
    .filter((r) => r.nip || r.nama);
}

export interface ParsedPembagianRow {
  npsn: string;
  namaSekolah: string;
  nipPengawas: string;
  namaPengawas: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  keterangan: string;
}

export async function parsePembagianExcel(file: File): Promise<ParsedPembagianRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  const today = new Date().toISOString().slice(0, 10);

  return json
    .map((row) => ({
      npsn: cleanExcelNpsn(getField(row, ['npsn'])),
      namaSekolah: getField(row, ['nama sekolah', 'nama_sekolah', 'sekolah']),
      nipPengawas: getField(row, ['nip pengawas', 'nip', 'nip pengawas binaan']).replace(/\s+/g, ''),
      namaPengawas: getField(row, ['nama pengawas', 'pengawas binaan', 'pengawas', 'nama']),
      tanggalMulai: getField(row, ['tanggal mulai', 'tgl mulai', 'tgl. mulai']) || today,
      tanggalSelesai: getField(row, ['tanggal selesai', 'tgl selesai', 'tgl. selesai']),
      keterangan: getField(row, ['keterangan', 'catatan']),
    }))
    .filter((r) => r.npsn || r.namaSekolah || r.nipPengawas || r.namaPengawas);
}

// ------------------------------------------------------------------
// Formal PDF Reports (Kedinasan)
// ------------------------------------------------------------------
export function exportSekolahPDF(schools: Sekolah[], title = 'Daftar Satuan Pendidikan SMP Kabupaten Lumajang', subtitle?: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawOfficialHeader(doc, title, subtitle || `Total: ${schools.length} Satuan Pendidikan`);

  autoTable(doc, {
    startY,
    head: [['No', 'NPSN', 'Nama Sekolah', 'Status', 'Kecamatan', 'Kepala Sekolah', 'Siswa', 'Status Binaan', 'Pengawas Binaan']],
    body: schools.map((s, idx) => [
      idx + 1,
      s.npsn,
      s.namaSekolah,
      s.statusSekolah,
      s.kecamatan,
      s.namaKepalaSekolah || '-',
      s.jumlahSiswa || 0,
      s.statusBinaan,
      s.assignedPengawasNama || '-',
    ]),
    styles: { fontSize: 8, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [12, 35, 64], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 6: { halign: 'right', cellWidth: 14 } },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  drawFooterPages(doc);
  doc.save(`laporan-sekolah-smp-lumajang-${todayStamp()}.pdf`);
}

export function exportPengawasPDF(
  pengawasList: Pengawas[],
  countByPengawas: Map<string, number>,
  subtitle?: string,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawOfficialHeader(
    doc,
    'Daftar Pengawas Sekolah Jenjang SMP Kabupaten Lumajang',
    subtitle || `Total: ${pengawasList.length} Pengawas Sekolah`,
  );

  autoTable(doc, {
    startY,
    head: [['No', 'Nama Lengkap', 'NIP', 'Pangkat/Golongan', 'Jabatan', 'Email', 'No. HP', 'Wilayah Tugas', 'Jml Binaan', 'Status']],
    body: pengawasList.map((p, idx) => [
      idx + 1,
      p.nama,
      p.nip,
      p.pangkat || '-',
      p.jabatan || '-',
      p.email || '-',
      p.nomorHp || '-',
      p.kecamatanTugas || '-',
      countByPengawas.get(p.id) || 0,
      p.status === 'active' ? 'Aktif' : p.status === 'pending' ? 'Menunggu' : p.status === 'rejected' ? 'Ditolak' : 'Nonaktif',
    ]),
    styles: { fontSize: 7.5, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [12, 35, 64], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 0: { halign: 'center', cellWidth: 9 }, 8: { halign: 'center', cellWidth: 16 } },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  drawFooterPages(doc);
  doc.save(`laporan-pengawas-smp-lumajang-${todayStamp()}.pdf`);
}

export function exportGenericPDF(
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][],
  filename: string,
  orientation: 'portrait' | 'landscape' = 'landscape',
) {
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const startY = drawOfficialHeader(doc, title, subtitle);

  autoTable(doc, {
    startY,
    head: [headers],
    body: rows,
    styles: { fontSize: 8, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [12, 35, 64], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  drawFooterPages(doc);
  doc.save(filename);
}

export function exportSuratPenetapanPDF(
  pengawasList: Pengawas[],
  schools: Sekolah[],
  periode: string,
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = drawOfficialHeader(
    doc,
    'Lampiran Penetapan Pembagian Wilayah Pengawasan Sekolah',
    `Jenjang SMP · Periode Tahun Pengawasan ${periode}`,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    'Berikut adalah daftar penetapan pembagian satuan pendidikan binaan bagi Pengawas Sekolah jenjang SMP di lingkungan Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang:',
    14,
    y + 2,
    { maxWidth: pageWidth - 28 },
  );
  y += 14;

  const bodyRows: (string | number)[][] = [];
  let no = 1;
  pengawasList
    .filter((p) => p.status === 'active')
    .forEach((p) => {
      const binaan = schools.filter((s) => s.assignedPengawasId === p.id);
      const schoolNames =
        binaan.length > 0
          ? binaan.map((s) => `• ${s.namaSekolah} (Kec. ${s.kecamatan})`).join('\n')
          : '(Belum ditetapkan sekolah binaan)';
      bodyRows.push([no++, `${p.nama}\nNIP. ${p.nip}\n${p.pangkat || '-'}`, schoolNames, binaan.length]);
    });

  autoTable(doc, {
    startY: y,
    head: [['No', 'Nama & NIP Pengawas', 'Daftar Sekolah Binaan', 'Jml']],
    body: bodyRows,
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [30, 41, 59], valign: 'top' },
    headStyles: { fillColor: [12, 35, 64], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 58 },
      3: { halign: 'center', cellWidth: 12 },
    },
    margin: { left: 14, right: 14, bottom: 32 },
  });

  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 30;
  const sigY = finalY > 230 ? (doc.addPage(), 25) : finalY + 14;
  const dateText = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Lumajang, ${dateText}`, pageWidth - 65, sigY);
  doc.text('Kepala Dinas Pendidikan dan Kebudayaan', pageWidth - 65, sigY + 5);
  doc.text('Kabupaten Lumajang,', pageWidth - 65, sigY + 10);
  doc.text('______________________________', pageWidth - 65, sigY + 30);
  doc.setFontSize(8.5);
  doc.text('NIP. ................................................', pageWidth - 65, sigY + 35);

  drawFooterPages(doc);
  doc.save(`penetapan-wilayah-pengawasan-smp-${periode.replace('/', '-')}.pdf`);
}
