import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'super_admin' | 'pengawas';
export type ApprovalStatus = 'pending' | 'active' | 'rejected' | 'inactive';
export type SchoolStatus = 'Negeri' | 'Swasta';
export type SupervisionStatus = 'Sudah Dibina' | 'Belum Dibina';
export type ActiveState = 'aktif' | 'nonaktif';
export type AssignmentState = 'aktif' | 'arsip';
export type RequestType = 'koreksi_profil' | 'perubahan_pembagian';
export type RequestStatus = 'menunggu' | 'disetujui' | 'ditolak';
export type AnnouncementStatus = 'dipublikasikan' | 'draft' | 'arsip';
export type NotificationCategory =
  | 'pendaftaran'
  | 'persetujuan'
  | 'penolakan'
  | 'pembagian'
  | 'pengumuman'
  | 'permohonan'
  | 'sistem';

export type NavMenuKey =
  | 'ringkasan'
  | 'sekolah'
  | 'pengawas'
  | 'pembagian'
  | 'peta'
  | 'laporan'
  | 'pengumuman'
  | 'permohonan'
  | 'audit'
  | 'profil';

export interface UserProfile {
  id: string;
  uid: string;
  fullName: string;
  email: string;
  nip: string;
  nik: string;
  pangkat: string;
  jabatan: string;
  jenjang: string;
  nomorHp: string;
  kecamatanTugas: string;
  photoUrl: string;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  rejectionReason: string;
  notifEnabled: boolean;
  keterangan: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type PeriodStatus = 'active' | 'inactive';

export interface SupervisionPeriod {
  id: string;
  periodId: string;
  periodName: string;
  startYear: number | null;
  endYear: number | null;
  status: PeriodStatus;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LegacyMigrationSummary {
  hasLegacyData: boolean;
  migrated: boolean;
  migratedToPeriodId: string;
  suggestedPeriodName: string;
  counts: {
    sekolah: number;
    pengawas: number;
    pembagian_sekolah: number;
    riwayat_pembagian: number;
    pengumuman: number;
    permohonan: number;
  };
  total: number;
}

export interface Pengawas {
  id: string;
  periodId?: string;
  userId: string;
  nip: string;
  nama: string;
  pangkat: string;
  jabatan: string;
  jenjang: string;
  email: string;
  nomorHp: string;
  kecamatanTugas: string;
  status: ApprovalStatus;
  keterangan: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Sekolah {
  id: string;
  periodId?: string;
  npsn: string;
  namaSekolah: string;
  statusSekolah: SchoolStatus;
  alamat: string;
  desa: string;
  kecamatan: string;
  namaKepalaSekolah: string;
  nomorHp: string;
  email: string;
  jumlahSiswa: number;
  latitude: number | null;
  longitude: number | null;
  hasCoordinates: boolean;
  assignedPengawasId: string;
  assignedPengawasUid: string;
  assignedPengawasNama: string;
  assignedPeriode: string;
  statusBinaan: SupervisionStatus;
  keterangan: string;
  status: ActiveState;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PembagianSekolah {
  id: string;
  periodId?: string;
  sekolahId: string;
  npsn: string;
  namaSekolah: string;
  kecamatan: string;
  statusSekolah: SchoolStatus;
  pengawasId: string;
  pengawasUid: string;
  pengawasNama: string;
  periode: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  status: AssignmentState;
  keterangan: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RiwayatPembagian {
  id: string;
  periodId?: string;
  pembagianId: string;
  sekolahId: string;
  namaSekolah: string;
  npsn: string;
  periode: string;
  pengawasLamaId: string;
  pengawasLamaNama: string;
  pengawasLamaUid: string;
  pengawasBaruId: string;
  pengawasBaruNama: string;
  pengawasBaruUid: string;
  tanggalPerubahan?: Timestamp | null;
  alasanPerubahan: string;
  userId: string;
  userNama: string;
}

export interface Permohonan {
  id: string;
  periodId?: string;
  userId: string;
  userNama: string;
  jenis: RequestType;
  sekolahId: string;
  namaSekolah: string;
  judul: string;
  pesan: string;
  status: RequestStatus;
  tanggapanAdmin: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PengumumanLink {
  label: string;
  url: string;
}

export interface Pengumuman {
  id: string;
  periodId?: string;
  judul: string;
  isi: string;
  tanggalPublikasi: string;
  status: AnnouncementStatus;
  pembuatNama: string;
  createdBy: string;
  tautan?: PengumumanLink[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Notifikasi {
  id: string;
  userId: string;
  judul: string;
  pesan: string;
  kategori: NotificationCategory;
  statusBaca: boolean;
  createdAt?: Timestamp | null;
}

export interface AuditLog {
  id: string;
  userId: string;
  userNama: string;
  userEmail: string;
  aktivitas: string;
  tabelData: string;
  targetId: string;
  dataSebelum: string;
  dataSesudah: string;
  createdAt?: Timestamp | null;
}

export interface PortalSetting {
  id: string;
  key: string;
  value: string;
  label: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export const SUPER_ADMIN_EMAILS = [
  'apsikablumajang@gmail.com',
  'apsikanlumajang@gmail.com',
];

export const KECAMATAN_LUMAJANG = [
  'Candipuro',
  'Gucialit',
  'Jatiroto',
  'Kedungjajang',
  'Klakah',
  'Kunir',
  'Lumajang',
  'Padang',
  'Pasirian',
  'Pasrujambe',
  'Pronojiwo',
  'Randuagung',
  'Ranuyoso',
  'Rowokangkung',
  'Senduro',
  'Sukodono',
  'Sumbersuko',
  'Tekung',
  'Tempeh',
  'Tempursari',
  'Yosowilangun',
] as const;

export const PANGKAT_GOLONGAN_OPTIONS = [
  'Penata Muda (III/a)',
  'Penata Muda Tk. I (III/b)',
  'Penata (III/c)',
  'Penata Tk. I (III/d)',
  'Pembina (IV/a)',
  'Pembina Tk. I (IV/b)',
  'Pembina Utama Muda (IV/c)',
  'Pembina Utama Madya (IV/d)',
  'Pembina Utama (IV/e)',
] as const;

export const JABATAN_PENGAWAS_OPTIONS = [
  'Pengawas Sekolah Ahli Pertama',
  'Pengawas Sekolah Ahli Muda',
  'Pengawas Sekolah Ahli Madya',
  'Pengawas Sekolah Ahli Utama',
  'Koordinator Pengawas Sekolah (Korwas)',
] as const;

export const JENJANG_OPTIONS = [
  'SMP',
  'SMP / MTs',
  'Pendidikan Dasar (SMP)',
] as const;

export const PERIODE_OPTIONS = [
  '2024/2025',
  '2025/2026',
  '2026/2027',
  '2027/2028',
] as const;

export function mergePeriodeOptions(customPeriodes: string[] = [], activePeriode?: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const push = (val?: string) => {
    const clean = (val || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    result.push(clean);
  };
  PERIODE_OPTIONS.forEach(push);
  customPeriodes.forEach(push);
  push(activePeriode);
  return result;
}

export const STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'Menunggu Persetujuan',
  active: 'Aktif',
  rejected: 'Ditolak',
  inactive: 'Dinonaktifkan',
};

export const NPSN_REGEX = /^[0-9]{8,10}$/;
export const DEFAULT_PERIODE = '2026/2027';

// Lumajang Regency center for Leaflet map
export const LUMAJANG_CENTER: [number, number] = [-8.1335, 113.2248];

export function sanitizeId(input: string): string {
  return input.trim().replace(/[^a-zA-Z0-9_-]/g, '');
}

export function toPeriodId(periodName: string): string {
  const clean = periodName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return clean || '2026';
}

export function parsePeriodYears(periodName: string): {
  startYear: number | null;
  endYear: number | null;
} {
  const matches = periodName.match(/\b(20\d{2})\b/g);
  if (!matches || matches.length === 0) {
    return { startYear: null, endYear: null };
  }
  const startYear = Number(matches[0]);
  const endYear = matches.length >= 2 ? Number(matches[1]) : startYear;
  return {
    startYear: Number.isFinite(startYear) ? startYear : null,
    endYear: Number.isFinite(endYear) ? endYear : null,
  };
}

export function formatTimestamp(ts?: Timestamp | null, withTime = false): string {
  if (!ts) return '-';
  try {
    const d = ts.toDate();
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(d);
  } catch {
    return '-';
  }
}

export function formatDateISO(iso: string): string {
  if (!iso) return '-';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(d);
}
