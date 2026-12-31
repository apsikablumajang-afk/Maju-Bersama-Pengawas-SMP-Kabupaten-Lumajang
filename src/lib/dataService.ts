import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  runTransaction,
  limit,
  deleteDoc,
  addDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_PERIODE,
  NPSN_REGEX,
  PERIODE_OPTIONS,
  SUPER_ADMIN_EMAILS,
  parsePeriodYears,
  sanitizeId,
  toPeriodId,
  type AnnouncementStatus,
  type ApprovalStatus,
  type AuditLog,
  type LegacyMigrationSummary,
  type Notifikasi,
  type NotificationCategory,
  type PembagianSekolah,
  type Pengawas,
  type Pengumuman,
  type PengumumanLink,
  type Permohonan,
  type RequestStatus,
  type RequestType,
  type RiwayatPembagian,
  type SchoolStatus,
  type Sekolah,
  type SupervisionPeriod,
  type UserProfile,
} from '../types';

export type PeriodScopedCollection =
  | 'sekolah'
  | 'pengawas'
  | 'pembagian_sekolah'
  | 'riwayat_pembagian'
  | 'pengumuman'
  | 'permohonan';

export function periodCol(periodId: string, name: PeriodScopedCollection) {
  return collection(db, 'periods', periodId, name);
}

export function periodDoc(periodId: string, name: PeriodScopedCollection, docId: string) {
  return doc(db, 'periods', periodId, name, docId);
}

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return SUPER_ADMIN_EMAILS.includes(email.toLowerCase());
}

function summarize(obj: unknown): string {
  if (!obj) return '';
  try {
    const str = JSON.stringify(obj);
    return str.length > 2900 ? `${str.slice(0, 2900)}...` : str;
  } catch {
    return String(obj).slice(0, 2900);
  }
}

function buildAuditDoc(
  actor: { uid: string; fullName: string; email: string },
  aktivitas: string,
  tabelData: string,
  targetId: string,
  dataSebelum: unknown,
  dataSesudah: unknown,
) {
  return {
    userId: actor.uid,
    userNama: (actor.fullName || actor.email || 'Pengguna').slice(0, 120),
    userEmail: (actor.email || '').slice(0, 150),
    aktivitas: aktivitas.slice(0, 160),
    tabelData: tabelData.slice(0, 80),
    targetId: targetId.slice(0, 128),
    dataSebelum: summarize(dataSebelum),
    dataSesudah: summarize(dataSesudah),
    createdAt: serverTimestamp(),
  };
}

function buildNotifDoc(
  userId: string,
  judul: string,
  pesan: string,
  kategori: NotificationCategory,
) {
  return {
    userId: userId.slice(0, 128),
    judul: judul.slice(0, 160),
    pesan: pesan.slice(0, 600),
    kategori,
    statusBaca: false,
    createdAt: serverTimestamp(),
  };
}

// ------------------------------------------------------------------
// Period Registry & Global Single Source of Truth
// ------------------------------------------------------------------
export async function fetchPeriods(): Promise<SupervisionPeriod[]> {
  try {
    const snap = await getDocs(query(collection(db, 'periods'), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SupervisionPeriod, 'id'>) }))
      .sort((a, b) => {
        const yearA = a.startYear ?? 0;
        const yearB = b.startYear ?? 0;
        if (yearA !== yearB) return yearB - yearA;
        return b.periodName.localeCompare(a.periodName);
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'periods');
  }
}

export async function fetchActivePeriodState(): Promise<{
  activePeriodId: string;
  activePeriodName: string;
}> {
  try {
    const [idSnap, nameSnap] = await Promise.all([
      getDoc(doc(db, 'settings', 'active_period_id')),
      getDoc(doc(db, 'settings', 'periode_aktif')),
    ]);
    const activePeriodName = nameSnap.exists()
      ? String(nameSnap.data().value || DEFAULT_PERIODE).trim()
      : DEFAULT_PERIODE;
    const activePeriodId = idSnap.exists()
      ? String(idSnap.data().value || toPeriodId(activePeriodName)).trim()
      : toPeriodId(activePeriodName);
    return { activePeriodId, activePeriodName };
  } catch {
    return {
      activePeriodId: toPeriodId(DEFAULT_PERIODE),
      activePeriodName: DEFAULT_PERIODE,
    };
  }
}

/**
 * Ensures /periods and settings/active_period_id are initialized once
 * from existing settings metadata (never copies operational data).
 */
export async function bootstrapPeriodsIfNeeded(actor: UserProfile): Promise<{
  periods: SupervisionPeriod[];
  activePeriodId: string;
  activePeriodName: string;
}> {
  const [existingPeriods, currentState, customList] = await Promise.all([
    fetchPeriods(),
    fetchActivePeriodState(),
    fetchCustomPeriodes(),
  ]);

  if (existingPeriods.length > 0) {
    const matchedActive =
      existingPeriods.find((p) => p.periodId === currentState.activePeriodId) ||
      existingPeriods.find((p) => p.status === 'active') ||
      existingPeriods[0];

    // Keep settings/active_period_id synced if missing or mismatched
    const idSnap = await getDoc(doc(db, 'settings', 'active_period_id'));
    if (!idSnap.exists() || String(idSnap.data().value) !== matchedActive.periodId) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'settings', 'active_period_id'), {
        key: 'active_period_id',
        value: matchedActive.periodId,
        label: 'ID Periode Tahun Pengawasan Aktif',
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'settings', 'periode_aktif'), {
        key: 'periode_aktif',
        value: matchedActive.periodName,
        label: 'Periode Tahun Pengawasan Aktif',
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }

    return {
      periods: existingPeriods,
      activePeriodId: matchedActive.periodId,
      activePeriodName: matchedActive.periodName,
    };
  }

  // First-time metadata registration from saved settings + defaults (zero operational data copied)
  const namesToSeed: string[] = [];
  const seenIds = new Set<string>();
  const addName = (nameRaw: string) => {
    const clean = nameRaw.trim().slice(0, 40);
    if (clean.length < 2) return;
    const id = toPeriodId(clean);
    if (seenIds.has(id)) return;
    seenIds.add(id);
    namesToSeed.push(clean);
  };

  addName(currentState.activePeriodName);
  customList.forEach(addName);
  PERIODE_OPTIONS.forEach(addName);

  const activeName = currentState.activePeriodName || DEFAULT_PERIODE;
  const activeId = toPeriodId(activeName);

  try {
    const batch = writeBatch(db);
    for (const name of namesToSeed) {
      const id = toPeriodId(name);
      const years = parsePeriodYears(name);
      batch.set(doc(db, 'periods', id), {
        periodId: id,
        periodName: name,
        startYear: years.startYear,
        endYear: years.endYear,
        status: id === activeId ? 'active' : 'inactive',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'settings', 'active_period_id'), {
      key: 'active_period_id',
      value: activeId,
      label: 'ID Periode Tahun Pengawasan Aktif',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'settings', 'periode_aktif'), {
      key: 'periode_aktif',
      value: activeName,
      label: 'Periode Tahun Pengawasan Aktif',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const refreshed = await fetchPeriods();
    return {
      periods: refreshed,
      activePeriodId: activeId,
      activePeriodName: activeName,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'periods');
  }
}

export async function createPeriod(
  actor: UserProfile,
  periodNameRaw: string,
  activateImmediately = false,
): Promise<SupervisionPeriod> {
  const cleanName = periodNameRaw.replace(/\|/g, ' ').trim().slice(0, 40);
  if (cleanName.length < 2) {
    throw new Error('Nama periode minimal 2 karakter, contoh: 2028 atau 2028/2029.');
  }
  const periodId = toPeriodId(cleanName);
  const periodRef = doc(db, 'periods', periodId);

  try {
    const existing = await getDoc(periodRef);
    if (existing.exists()) {
      throw new Error(`Periode "${existing.data().periodName}" sudah tersedia.`);
    }

    const years = parsePeriodYears(cleanName);
    const batch = writeBatch(db);
    batch.set(periodRef, {
      periodId,
      periodName: cleanName,
      startYear: years.startYear,
      endYear: years.endYear,
      status: activateImmediately ? 'active' : 'inactive',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (activateImmediately) {
      const allSnap = await getDocs(query(collection(db, 'periods'), limit(100)));
      allSnap.docs.forEach((d) => {
        if (d.id !== periodId && d.data().status === 'active') {
          batch.update(d.ref, { status: 'inactive', updatedAt: serverTimestamp() });
        }
      });
      batch.set(doc(db, 'settings', 'active_period_id'), {
        key: 'active_period_id',
        value: periodId,
        label: 'ID Periode Tahun Pengawasan Aktif',
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'settings', 'periode_aktif'), {
        key: 'periode_aktif',
        value: cleanName,
        label: 'Periode Tahun Pengawasan Aktif',
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        activateImmediately ? 'Buat & Aktifkan Periode Baru' : 'Buat Periode Pengawasan Baru',
        'periods',
        periodId,
        null,
        { periodId, periodName: cleanName, status: activateImmediately ? 'active' : 'inactive' },
      ),
    );
    await batch.commit();

    const created = await getDoc(periodRef);
    return { id: created.id, ...(created.data() as Omit<SupervisionPeriod, 'id'>) };
  } catch (err) {
    if (err instanceof Error && err.message.includes('sudah tersedia')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}`);
  }
}

export async function activatePeriod(
  actor: UserProfile,
  targetPeriod: SupervisionPeriod,
): Promise<void> {
  try {
    const allSnap = await getDocs(query(collection(db, 'periods'), limit(100)));
    const batch = writeBatch(db);

    allSnap.docs.forEach((d) => {
      if (d.id === targetPeriod.periodId) {
        batch.update(d.ref, { status: 'active', updatedAt: serverTimestamp() });
      } else if (d.data().status === 'active') {
        batch.update(d.ref, { status: 'inactive', updatedAt: serverTimestamp() });
      }
    });

    batch.set(doc(db, 'settings', 'active_period_id'), {
      key: 'active_period_id',
      value: targetPeriod.periodId,
      label: 'ID Periode Tahun Pengawasan Aktif',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'settings', 'periode_aktif'), {
      key: 'periode_aktif',
      value: targetPeriod.periodName,
      label: 'Periode Tahun Pengawasan Aktif',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Ganti Periode Pengawasan Aktif',
        'periods',
        targetPeriod.periodId,
        null,
        { periodId: targetPeriod.periodId, periodName: targetPeriod.periodName },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${targetPeriod.periodId}`);
  }
}

export async function updatePeriod(
  actor: UserProfile,
  targetPeriod: SupervisionPeriod,
  input: {
    periodName: string;
    startYear: number | null;
    endYear: number | null;
  },
): Promise<SupervisionPeriod> {
  const periodId = targetPeriod.periodId;
  const cleanName = input.periodName.replace(/\|/g, ' ').trim().slice(0, 40);
  if (cleanName.length < 2) {
    throw new Error('Nama periode minimal 2 karakter, contoh: 2026 atau 2026/2027.');
  }

  const parsedStart = input.startYear;
  const parsedEnd = input.endYear;
  if (parsedStart !== null && (!Number.isInteger(parsedStart) || parsedStart < 1990 || parsedStart > 2150)) {
    throw new Error('Tahun mulai harus berupa angka bulat antara 1990 hingga 2150.');
  }
  if (parsedEnd !== null && (!Number.isInteger(parsedEnd) || parsedEnd < 1990 || parsedEnd > 2150)) {
    throw new Error('Tahun akhir harus berupa angka bulat antara 1990 hingga 2150.');
  }
  if (parsedStart !== null && parsedEnd !== null && parsedEnd < parsedStart) {
    throw new Error('Tahun akhir tidak boleh lebih kecil dari tahun mulai.');
  }

  try {
    const [allPeriodsSnap, activeState] = await Promise.all([
      getDocs(query(collection(db, 'periods'), limit(100))),
      fetchActivePeriodState(),
    ]);

    const duplicate = allPeriodsSnap.docs.find(
      (d) =>
        d.id !== periodId &&
        String(d.data().periodName || '').trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(`Nama periode "${cleanName}" sudah digunakan oleh periode lain.`);
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'periods', periodId), {
      periodName: cleanName,
      startYear: parsedStart,
      endYear: parsedEnd,
      updatedAt: serverTimestamp(),
    });

    if (activeState.activePeriodId === periodId || targetPeriod.status === 'active') {
      batch.set(doc(db, 'settings', 'periode_aktif'), {
        key: 'periode_aktif',
        value: cleanName,
        label: 'Periode Tahun Pengawasan Aktif',
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Ubah Periode Tahun Pengawasan',
        'periods',
        periodId,
        {
          periodName: targetPeriod.periodName,
          startYear: targetPeriod.startYear ?? null,
          endYear: targetPeriod.endYear ?? null,
        },
        {
          periodName: cleanName,
          startYear: parsedStart,
          endYear: parsedEnd,
        },
      ),
    );
    await batch.commit();

    const updatedSnap = await getDoc(doc(db, 'periods', periodId));
    return { id: updatedSnap.id, ...(updatedSnap.data() as Omit<SupervisionPeriod, 'id'>) };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Nama periode') ||
        err.message.includes('Tahun mulai') ||
        err.message.includes('Tahun akhir'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}`);
  }
}

export interface PeriodDataSummary {
  sekolah: number;
  pengawas: number;
  pembagian_sekolah: number;
  riwayat_pembagian: number;
  pengumuman: number;
  permohonan: number;
  total: number;
}

export async function getPeriodDataSummary(periodId: string): Promise<PeriodDataSummary> {
  try {
    const [sekSnap, pengSnap, pembSnap, riwSnap, pengumSnap, permSnap] = await Promise.all([
      getDocs(query(periodCol(periodId, 'sekolah'), limit(500))),
      getDocs(query(periodCol(periodId, 'pengawas'), limit(300))),
      getDocs(query(periodCol(periodId, 'pembagian_sekolah'), limit(500))),
      getDocs(query(periodCol(periodId, 'riwayat_pembagian'), limit(300))),
      getDocs(query(periodCol(periodId, 'pengumuman'), limit(100))),
      getDocs(query(periodCol(periodId, 'permohonan'), limit(200))),
    ]);

    const sekolah = sekSnap.size;
    const pengawas = pengSnap.size;
    const pembagian_sekolah = pembSnap.size;
    const riwayat_pembagian = riwSnap.size;
    const pengumuman = pengumSnap.size;
    const permohonan = permSnap.size;
    return {
      sekolah,
      pengawas,
      pembagian_sekolah,
      riwayat_pembagian,
      pengumuman,
      permohonan,
      total: sekolah + pengawas + pembagian_sekolah + riwayat_pembagian + pengumuman + permohonan,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}`);
  }
}

export async function deletePeriod(
  actor: UserProfile,
  targetPeriod: SupervisionPeriod,
): Promise<{ deletedDocs: number }> {
  const periodId = targetPeriod.periodId;
  try {
    const [activeState, allPeriodsSnap] = await Promise.all([
      fetchActivePeriodState(),
      getDocs(query(collection(db, 'periods'), limit(100))),
    ]);

    if (targetPeriod.status === 'active' || activeState.activePeriodId === periodId) {
      throw new Error('Periode yang sedang aktif tidak dapat dihapus. Aktifkan periode lain terlebih dahulu.');
    }
    if (allPeriodsSnap.size <= 1) {
      throw new Error('Minimal harus tersisa satu periode tahun pengawasan di dalam sistem.');
    }

    const subcollections: PeriodScopedCollection[] = [
      'sekolah',
      'pengawas',
      'pembagian_sekolah',
      'riwayat_pembagian',
      'pengumuman',
      'permohonan',
    ];

    const refsToDelete: Array<ReturnType<typeof doc>> = [];
    for (const sub of subcollections) {
      const snap = await getDocs(query(periodCol(periodId, sub), limit(500)));
      snap.docs.forEach((d) => refsToDelete.push(d.ref));
    }
    const deletedDocs = refsToDelete.length;

    const chunkSize = 300;
    for (let i = 0; i < refsToDelete.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + chunkSize)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    const finishBatch = writeBatch(db);
    finishBatch.delete(doc(db, 'periods', periodId));
    finishBatch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Hapus Periode Tahun Pengawasan',
        'periods',
        periodId,
        { periodId, periodName: targetPeriod.periodName, jumlahDokumenDihapus: deletedDocs },
        null,
      ),
    );
    await finishBatch.commit();

    return { deletedDocs };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('tidak dapat dihapus') || err.message.includes('Minimal harus tersisa'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}`);
  }
}

// ------------------------------------------------------------------
// Safe Legacy Data Detection & Admin-Verified Migration
// (Copies legacy root docs into target period; keeps root as backup!)
// ------------------------------------------------------------------
export async function detectLegacyMigrationStatus(): Promise<LegacyMigrationSummary> {
  const emptyCounts = {
    sekolah: 0,
    pengawas: 0,
    pembagian_sekolah: 0,
    riwayat_pembagian: 0,
    pengumuman: 0,
    permohonan: 0,
  };

  try {
    const migSnap = await getDoc(doc(db, 'settings', 'legacy_migration'));
    if (migSnap.exists()) {
      return {
        hasLegacyData: false,
        migrated: true,
        migratedToPeriodId: String(migSnap.data().value || ''),
        suggestedPeriodName: '',
        counts: emptyCounts,
        total: 0,
      };
    }

    const [sekSnap, pengSnap, pembSnap, riwSnap, pengumSnap, permSnap] = await Promise.all([
      getDocs(query(collection(db, 'sekolah'), limit(500))),
      getDocs(query(collection(db, 'pengawas'), limit(300))),
      getDocs(query(collection(db, 'pembagian_sekolah'), limit(500))),
      getDocs(query(collection(db, 'riwayat_pembagian'), limit(300))),
      getDocs(query(collection(db, 'pengumuman'), limit(100))),
      getDocs(query(collection(db, 'permohonan'), limit(200))),
    ]);

    const counts = {
      sekolah: sekSnap.size,
      pengawas: pengSnap.size,
      pembagian_sekolah: pembSnap.size,
      riwayat_pembagian: riwSnap.size,
      pengumuman: pengumSnap.size,
      permohonan: permSnap.size,
    };
    const total =
      counts.sekolah +
      counts.pengawas +
      counts.pembagian_sekolah +
      counts.riwayat_pembagian +
      counts.pengumuman +
      counts.permohonan;

    // Infer suggested period from existing records if present
    const periodeFreq = new Map<string, number>();
    const bump = (v: unknown) => {
      const s = String(v || '').trim();
      if (s.length >= 2) periodeFreq.set(s, (periodeFreq.get(s) || 0) + 1);
    };
    pembSnap.docs.forEach((d) => bump(d.data().periode));
    sekSnap.docs.forEach((d) => bump(d.data().assignedPeriode));

    let suggested = '';
    let bestCount = 0;
    periodeFreq.forEach((c, name) => {
      if (c > bestCount) {
        bestCount = c;
        suggested = name;
      }
    });

    return {
      hasLegacyData: total > 0,
      migrated: false,
      migratedToPeriodId: '',
      suggestedPeriodName: suggested,
      counts,
      total,
    };
  } catch {
    return {
      hasLegacyData: false,
      migrated: false,
      migratedToPeriodId: '',
      suggestedPeriodName: '',
      counts: emptyCounts,
      total: 0,
    };
  }
}

export async function migrateLegacyDataToPeriod(
  actor: UserProfile,
  targetPeriod: SupervisionPeriod,
): Promise<{ migratedCount: number }> {
  const targetPeriodId = targetPeriod.periodId;
  try {
    const [sekSnap, pengSnap, pembSnap, riwSnap, pengumSnap, permSnap] = await Promise.all([
      getDocs(query(collection(db, 'sekolah'), limit(500))),
      getDocs(query(collection(db, 'pengawas'), limit(300))),
      getDocs(query(collection(db, 'pembagian_sekolah'), limit(500))),
      getDocs(query(collection(db, 'riwayat_pembagian'), limit(300))),
      getDocs(query(collection(db, 'pengumuman'), limit(100))),
      getDocs(query(collection(db, 'permohonan'), limit(200))),
    ]);

    const ops: Array<{ col: PeriodScopedCollection; id: string; data: Record<string, unknown> }> = [];

    pengSnap.docs.forEach((d) => {
      const r = d.data();
      ops.push({
        col: 'pengawas',
        id: d.id,
        data: {
          periodId: targetPeriodId,
          userId: String(r.userId || '').slice(0, 128),
          nip: String(r.nip || '-').slice(0, 30) || '-',
          nama: String(r.nama || 'Pengawas').slice(0, 120),
          pangkat: String(r.pangkat || '').slice(0, 80),
          jabatan: String(r.jabatan || '').slice(0, 100),
          jenjang: String(r.jenjang || 'SMP').slice(0, 40),
          email: String(r.email || '').slice(0, 150),
          nomorHp: String(r.nomorHp || '').slice(0, 30),
          kecamatanTugas: String(r.kecamatanTugas || '').slice(0, 80),
          status: ['active', 'pending', 'rejected', 'inactive'].includes(String(r.status))
            ? r.status
            : 'active',
          keterangan: String(r.keterangan || '').slice(0, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });

    sekSnap.docs.forEach((d) => {
      const r = d.data();
      const hasCoords =
        typeof r.latitude === 'number' &&
        typeof r.longitude === 'number' &&
        Number.isFinite(r.latitude) &&
        Number.isFinite(r.longitude);
      ops.push({
        col: 'sekolah',
        id: d.id,
        data: {
          periodId: targetPeriodId,
          npsn: String(r.npsn || d.id).slice(0, 10),
          namaSekolah: String(r.namaSekolah || 'Sekolah').slice(0, 160),
          statusSekolah: r.statusSekolah === 'Swasta' ? 'Swasta' : 'Negeri',
          alamat: String(r.alamat || '').slice(0, 300),
          desa: String(r.desa || '').slice(0, 100),
          kecamatan: String(r.kecamatan || 'Lumajang').slice(0, 80),
          namaKepalaSekolah: String(r.namaKepalaSekolah || '').slice(0, 120),
          nomorHp: String(r.nomorHp || '').slice(0, 30),
          email: String(r.email || '').slice(0, 150),
          jumlahSiswa: Math.max(0, Math.round(Number(r.jumlahSiswa) || 0)),
          latitude: hasCoords ? r.latitude : null,
          longitude: hasCoords ? r.longitude : null,
          hasCoordinates: Boolean(hasCoords),
          assignedPengawasId: String(r.assignedPengawasId || '').slice(0, 128),
          assignedPengawasUid: String(r.assignedPengawasUid || '').slice(0, 128),
          assignedPengawasNama: String(r.assignedPengawasNama || '').slice(0, 120),
          assignedPeriode: String(r.assignedPeriode || targetPeriod.periodName).slice(0, 40),
          statusBinaan: r.statusBinaan === 'Sudah Dibina' ? 'Sudah Dibina' : 'Belum Dibina',
          keterangan: String(r.keterangan || '').slice(0, 500),
          status: r.status === 'nonaktif' ? 'nonaktif' : 'aktif',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });

    pembSnap.docs.forEach((d) => {
      const r = d.data();
      ops.push({
        col: 'pembagian_sekolah',
        id: d.id,
        data: {
          periodId: targetPeriodId,
          sekolahId: String(r.sekolahId || '').slice(0, 128),
          npsn: String(r.npsn || '-').slice(0, 20),
          namaSekolah: String(r.namaSekolah || '-').slice(0, 160),
          kecamatan: String(r.kecamatan || '-').slice(0, 80),
          statusSekolah: r.statusSekolah === 'Swasta' ? 'Swasta' : 'Negeri',
          pengawasId: String(r.pengawasId || '-').slice(0, 128),
          pengawasUid: String(r.pengawasUid || '').slice(0, 128),
          pengawasNama: String(r.pengawasNama || '-').slice(0, 120),
          periode: String(r.periode || targetPeriod.periodName).slice(0, 40),
          tanggalMulai: String(r.tanggalMulai || new Date().toISOString().slice(0, 10)).slice(0, 20),
          tanggalSelesai: String(r.tanggalSelesai || '').slice(0, 20),
          status: r.status === 'arsip' ? 'arsip' : 'aktif',
          keterangan: String(r.keterangan || '').slice(0, 500),
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });

    riwSnap.docs.forEach((d) => {
      const r = d.data();
      ops.push({
        col: 'riwayat_pembagian',
        id: d.id,
        data: {
          periodId: targetPeriodId,
          pembagianId: String(r.pembagianId || d.id).slice(0, 128),
          sekolahId: String(r.sekolahId || '-').slice(0, 128),
          namaSekolah: String(r.namaSekolah || '-').slice(0, 160),
          npsn: String(r.npsn || '').slice(0, 20),
          periode: String(r.periode || targetPeriod.periodName).slice(0, 40),
          pengawasLamaId: String(r.pengawasLamaId || '').slice(0, 128),
          pengawasLamaNama: String(r.pengawasLamaNama || '').slice(0, 120),
          pengawasLamaUid: String(r.pengawasLamaUid || '').slice(0, 128),
          pengawasBaruId: String(r.pengawasBaruId || '').slice(0, 128),
          pengawasBaruNama: String(r.pengawasBaruNama || '').slice(0, 120),
          pengawasBaruUid: String(r.pengawasBaruUid || '').slice(0, 128),
          tanggalPerubahan: serverTimestamp(),
          alasanPerubahan: String(r.alasanPerubahan || '').slice(0, 500),
          userId: actor.uid,
          userNama: String(r.userNama || actor.fullName).slice(0, 120),
        },
      });
    });

    pengumSnap.docs.forEach((d) => {
      const r = d.data();
      const validTautan = Array.isArray(r.tautan)
        ? r.tautan
            .filter(
              (l: unknown): l is PengumumanLink =>
                typeof l === 'object' &&
                l !== null &&
                typeof (l as PengumumanLink).url === 'string' &&
                /^https?:\/\//i.test((l as PengumumanLink).url.trim()),
            )
            .slice(0, 5)
            .map((l: PengumumanLink) => ({
              label: String(l.label || '').trim().slice(0, 120),
              url: l.url.trim().slice(0, 1000),
            }))
        : [];

      const payload: Record<string, unknown> = {
        periodId: targetPeriodId,
        judul: String(r.judul || 'Pengumuman').slice(0, 160),
        isi: String(r.isi || '-').slice(0, 4000),
        tanggalPublikasi: String(r.tanggalPublikasi || new Date().toISOString().slice(0, 10)).slice(0, 30),
        status: ['dipublikasikan', 'draft', 'arsip'].includes(String(r.status))
          ? r.status
          : 'dipublikasikan',
        pembuatNama: String(r.pembuatNama || actor.fullName).slice(0, 120),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (validTautan.length > 0) {
        payload.tautan = validTautan;
      }
      ops.push({ col: 'pengumuman', id: d.id, data: payload });
    });

    permSnap.docs.forEach((d) => {
      const r = d.data();
      ops.push({
        col: 'permohonan',
        id: d.id,
        data: {
          periodId: targetPeriodId,
          userId: String(r.userId || actor.uid).slice(0, 128),
          userNama: String(r.userNama || '-').slice(0, 120),
          jenis: r.jenis === 'koreksi_profil' ? 'koreksi_profil' : 'perubahan_pembagian',
          sekolahId: String(r.sekolahId || '').slice(0, 128),
          namaSekolah: String(r.namaSekolah || '').slice(0, 160),
          judul: String(r.judul || 'Permohonan').slice(0, 160),
          pesan: String(r.pesan || '-').slice(0, 1000),
          status: ['menunggu', 'disetujui', 'ditolak'].includes(String(r.status))
            ? r.status
            : 'menunggu',
          tanggapanAdmin: String(r.tanggapanAdmin || '').slice(0, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });

    // Write in chunks of 300 (Firestore batch limit is 500)
    const chunkSize = 300;
    for (let i = 0; i < ops.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + chunkSize)) {
        batch.set(periodDoc(targetPeriodId, op.col, op.id), op.data);
      }
      await batch.commit();
    }

    // Mark migration completed (original root docs stay untouched as backup!)
    const finishBatch = writeBatch(db);
    finishBatch.set(doc(db, 'settings', 'legacy_migration'), {
      key: 'legacy_migration',
      value: targetPeriodId,
      label: `Data lama dimigrasikan ke periode ${targetPeriod.periodName}`,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    finishBatch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Migrasi Data Lama ke Periode',
        'periods',
        targetPeriodId,
        { sumber: 'koleksi_utama_backup', jumlahDokumen: ops.length },
        { targetPeriodId, targetPeriodName: targetPeriod.periodName, jumlahDimigrasikan: ops.length },
      ),
    );
    await finishBatch.commit();

    return { migratedCount: ops.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${targetPeriodId}`);
  }
}

// ------------------------------------------------------------------
// Pre-Authorized Supervisor Emails (Direct Login Support)
// ------------------------------------------------------------------
export interface AuthorizedEmailRecord {
  emailHash: string;
  email: string;
  periodId: string;
  pengawasId: string;
  nip: string;
  nama: string;
  pangkat: string;
  jabatan: string;
  jenjang: string;
  nomorHp: string;
  kecamatanTugas: string;
  keterangan: string;
  status: ApprovalStatus;
  linkedUid: string;
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidAuthEmail(raw: string): boolean {
  const e = normalizeEmail(raw);
  return e.length >= 3 && e.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

export async function hashEmailKey(rawEmail: string): Promise<string> {
  const normalized = normalizeEmail(rawEmail);
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildAuthorizedEmailFields(params: {
  emailHash: string;
  email: string;
  periodId: string;
  pengawasId: string;
  nip: string;
  nama: string;
  pangkat: string;
  jabatan: string;
  jenjang: string;
  nomorHp: string;
  kecamatanTugas: string;
  keterangan: string;
  status: ApprovalStatus;
  linkedUid: string;
}) {
  const trimmedName = (params.nama || '').trim();
  return {
    emailHash: params.emailHash,
    email: normalizeEmail(params.email).slice(0, 150),
    periodId: params.periodId,
    pengawasId: params.pengawasId,
    nip: (params.nip || '').trim().slice(0, 30),
    nama: (trimmedName.length >= 2 ? trimmedName : 'Pengawas Sekolah').slice(0, 120),
    pangkat: (params.pangkat || '').trim().slice(0, 80),
    jabatan: (params.jabatan || 'Pengawas Sekolah Ahli Madya').trim().slice(0, 100),
    jenjang: (params.jenjang || 'SMP').trim().slice(0, 40),
    nomorHp: (params.nomorHp || '').trim().slice(0, 30),
    kecamatanTugas: (params.kecamatanTugas || '').trim().slice(0, 80),
    keterangan: (params.keterangan || '').trim().slice(0, 500),
    status: params.status,
    linkedUid: (params.linkedUid || '').trim().slice(0, 128),
  };
}

export async function fetchAuthorizedEmail(email: string): Promise<AuthorizedEmailRecord | null> {
  if (!isValidAuthEmail(email)) return null;
  const emailHash = await hashEmailKey(email);
  try {
    const snap = await getDoc(doc(db, 'authorized_emails', emailHash));
    if (!snap.exists()) return null;
    return snap.data() as AuthorizedEmailRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `authorized_emails/${emailHash}`);
  }
}

export async function tryAutoActivatePreauthorizedUser(
  uid: string,
  email: string,
  displayName: string,
  photoURL: string,
  existingPendingProfile?: UserProfile | null,
): Promise<{ profile: UserProfile; autoActivated: boolean } | null> {
  if (!isValidAuthEmail(email)) return null;
  if (
    existingPendingProfile &&
    (existingPendingProfile.role !== 'pengawas' || existingPendingProfile.approvalStatus !== 'pending')
  ) {
    return null;
  }

  const authRec = await fetchAuthorizedEmail(email);
  if (!authRec || authRec.status !== 'active') return null;

  const cleanEmail = normalizeEmail(email).slice(0, 150);
  const rawName = (authRec.nama || displayName || '').trim();
  const safeName = (rawName.length >= 2 ? rawName : 'Pengawas Sekolah').slice(0, 120);
  const userRef = doc(db, 'users', uid);
  const authRef = doc(db, 'authorized_emails', authRec.emailHash);

  try {
    const batch = writeBatch(db);
    if (existingPendingProfile) {
      batch.update(userRef, {
        approvalStatus: 'active',
        rejectionReason: '',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(userRef, {
        uid,
        fullName: safeName,
        email: cleanEmail,
        nip: (authRec.nip || '').trim().slice(0, 30),
        nik: '',
        pangkat: (authRec.pangkat || '').trim().slice(0, 80),
        jabatan: (authRec.jabatan || 'Pengawas Sekolah Ahli Madya').trim().slice(0, 100),
        jenjang: (authRec.jenjang || 'SMP').trim().slice(0, 40),
        nomorHp: (authRec.nomorHp || '').trim().slice(0, 30),
        kecamatanTugas: (authRec.kecamatanTugas || '').trim().slice(0, 80),
        photoUrl: (photoURL || '').trim().slice(0, 500),
        role: 'pengawas' as const,
        approvalStatus: 'active' as const,
        rejectionReason: '',
        notifEnabled: true,
        keterangan: (authRec.keterangan || 'Diaktifkan otomatis dari data pengawas portal.').trim().slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!authRec.linkedUid) {
      batch.update(authRef, {
        linkedUid: uid,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        {
          uid,
          fullName: existingPendingProfile?.fullName || safeName,
          email: cleanEmail,
        },
        'Aktivasi Otomatis Akun Pengawas',
        'users',
        uid,
        existingPendingProfile ? { approvalStatus: 'pending' } : null,
        {
          email: cleanEmail,
          nama: existingPendingProfile?.fullName || safeName,
          pengawasId: authRec.pengawasId,
          periodId: authRec.periodId,
          approvalStatus: 'active',
        },
      ),
    );

    await batch.commit();
    const created = await getDoc(userRef);
    return {
      profile: { id: created.id, ...(created.data() as Omit<UserProfile, 'id'>) },
      autoActivated: true,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

/**
 * Links active pengawas record(s) and their assigned schools in the active period
 * to the signed-in supervisor's Firebase Auth UID so they can immediately manage
 * their assigned schools. Runs with 0 writes once already linked.
 */
export async function linkPengawasRecordsToUid(
  userProfile: UserProfile,
  activePeriodId: string,
): Promise<number> {
  if (userProfile.role !== 'pengawas' || userProfile.approvalStatus !== 'active') return 0;
  const userEmail = normalizeEmail(userProfile.email);
  if (!isValidAuthEmail(userEmail)) return 0;

  let linkedCount = 0;

  // Step 1: Ensure pengawas doc(s) matching this email have userId set
  const pengawasSnap = await getDocs(query(periodCol(activePeriodId, 'pengawas'), limit(300)));
  const matchedIds: string[] = [];
  const pengawasBatch = writeBatch(db);
  let pengawasOps = 0;

  pengawasSnap.forEach((d) => {
    const data = d.data() as Omit<Pengawas, 'id'>;
    if (data.status === 'active' && normalizeEmail(data.email) === userEmail) {
      matchedIds.push(d.id);
      if (!data.userId) {
        pengawasBatch.update(d.ref, {
          userId: userProfile.uid,
          updatedAt: serverTimestamp(),
        });
        pengawasOps++;
        linkedCount++;
      }
    }
  });

  if (pengawasOps > 0) {
    try {
      await pengawasBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `periods/${activePeriodId}/pengawas`);
    }
  }

  // Step 2: Link any pre-assigned schools missing assignedPengawasUid
  for (const pengawasId of matchedIds) {
    const schoolSnap = await getDocs(
      query(
        periodCol(activePeriodId, 'sekolah'),
        where('assignedPengawasId', '==', pengawasId),
        limit(300),
      ),
    );
    const unlinkedRefs = schoolSnap.docs
      .filter((d) => !String(d.data().assignedPengawasUid || '').trim())
      .map((d) => d.ref);

    const chunkSize = 200;
    for (let i = 0; i < unlinkedRefs.length; i += chunkSize) {
      const chunk = unlinkedRefs.slice(i, i + chunkSize);
      const schoolBatch = writeBatch(db);
      chunk.forEach((ref) => {
        schoolBatch.update(ref, {
          assignedPengawasUid: userProfile.uid,
          updatedAt: serverTimestamp(),
        });
      });
      try {
        await schoolBatch.commit();
        linkedCount += chunk.length;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `periods/${activePeriodId}/sekolah`);
      }
    }
  }

  // Step 3: Ensure authorized_emails.linkedUid is populated
  try {
    const emailHash = await hashEmailKey(userEmail);
    const authRef = doc(db, 'authorized_emails', emailHash);
    const authSnap = await getDoc(authRef);
    if (authSnap.exists() && authSnap.data().status === 'active' && !authSnap.data().linkedUid) {
      await updateDoc(authRef, {
        linkedUid: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if pre-auth record doesn't exist (e.g., manually approved user)
  }

  return linkedCount;
}

/**
 * Ensures any existing supervisors added in Menu Data Pengawas before this feature
 * (or edited without syncing) are registered in /authorized_emails. Performs 0 writes
 * once already in sync.
 */
export async function syncMissingAuthorizedEmails(
  actor: UserProfile,
  periodId: string,
  pengawasList: Pengawas[],
): Promise<number> {
  if (actor.role !== 'super_admin') return 0;
  const candidates = pengawasList.filter((p) => isValidAuthEmail(p.email));
  if (candidates.length === 0) return 0;

  const existingSnap = await getDocs(query(collection(db, 'authorized_emails'), limit(500)));
  const existingMap = new Map<string, AuthorizedEmailRecord>();
  existingSnap.forEach((d) => {
    existingMap.set(d.id, d.data() as AuthorizedEmailRecord);
  });

  const batch = writeBatch(db);
  let ops = 0;

  for (const p of candidates) {
    const emailHash = await hashEmailKey(p.email);
    const existing = existingMap.get(emailHash);
    const desiredLinkedUid = p.userId || existing?.linkedUid || '';
    const fields = buildAuthorizedEmailFields({
      emailHash,
      email: p.email,
      periodId,
      pengawasId: p.id,
      nip: p.nip,
      nama: p.nama,
      pangkat: p.pangkat,
      jabatan: p.jabatan,
      jenjang: p.jenjang,
      nomorHp: p.nomorHp,
      kecamatanTugas: p.kecamatanTugas,
      keterangan: p.keterangan,
      status: p.status,
      linkedUid: desiredLinkedUid,
    });

    if (
      existing &&
      existing.status === fields.status &&
      existing.periodId === fields.periodId &&
      existing.pengawasId === fields.pengawasId &&
      existing.linkedUid === fields.linkedUid &&
      existing.nama === fields.nama &&
      existing.nip === fields.nip
    ) {
      continue;
    }

    const ref = doc(db, 'authorized_emails', emailHash);
    if (existing) {
      batch.update(ref, {
        periodId: fields.periodId,
        pengawasId: fields.pengawasId,
        nip: fields.nip,
        nama: fields.nama,
        pangkat: fields.pangkat,
        jabatan: fields.jabatan,
        jenjang: fields.jenjang,
        nomorHp: fields.nomorHp,
        kecamatanTugas: fields.kecamatanTugas,
        keterangan: fields.keterangan,
        status: fields.status,
        linkedUid: fields.linkedUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    ops++;
    if (ops >= 400) break;
  }

  if (ops === 0) return 0;
  try {
    await batch.commit();
    return ops;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'authorized_emails');
  }
}

// ------------------------------------------------------------------
// User Profile & Bootstrap Admin (GLOBAL)
// ------------------------------------------------------------------
export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<UserProfile, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function bootstrapSuperAdmin(
  uid: string,
  email: string,
  displayName: string,
  photoURL: string,
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const trimmedName = (displayName || '').trim();
  const safeName = (trimmedName.length >= 2 ? trimmedName : 'Administrator Utama').slice(0, 120);
  const safeEmail = (email || '').trim().toLowerCase().slice(0, 150);

  const data = {
    uid,
    fullName: safeName,
    email: safeEmail,
    nip: '',
    nik: '',
    pangkat: '',
    jabatan: 'Super Admin Dinas Pendidikan',
    jenjang: 'SMP',
    nomorHp: '',
    kecamatanTugas: 'Lumajang',
    photoUrl: (photoURL || '').trim().slice(0, 500),
    role: 'super_admin' as const,
    approvalStatus: 'active' as const,
    rejectionReason: '',
    notifEnabled: true,
    keterangan: 'Akun administrator utama terverifikasi.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  try {
    const created = await getDoc(doc(db, 'users', uid));
    return { id: created.id, ...(created.data() as Omit<UserProfile, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export interface RegisterPengawasInput {
  fullName: string;
  nip: string;
  nik: string;
  pangkat: string;
  jabatan: string;
  jenjang: string;
  nomorHp: string;
  kecamatanTugas: string;
  keterangan: string;
  photoUrl: string;
}

export async function checkNipAvailable(nipRaw: string, currentUid?: string): Promise<boolean> {
  const cleanNip = sanitizeId(nipRaw);
  if (!cleanNip) return false;
  try {
    const snap = await getDoc(doc(db, 'nip_registry', cleanNip));
    if (!snap.exists()) return true;
    return currentUid ? snap.data().ownerUid === currentUid : false;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `nip_registry/${cleanNip}`);
  }
}

export async function registerPengawasAccount(
  uid: string,
  email: string,
  input: RegisterPengawasInput,
  isResubmit = false,
  existingUser?: UserProfile | null,
): Promise<UserProfile> {
  const cleanNip = sanitizeId(input.nip);
  if (!cleanNip || cleanNip.length < 6) {
    throw new Error('NIP harus terdiri dari minimal 6 digit angka yang valid.');
  }

  const available = await checkNipAvailable(cleanNip, uid);
  if (!available) {
    throw new Error('NIP tersebut sudah terdaftar pada akun lain. Periksa kembali NIP Anda atau hubungi administrator.');
  }

  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', uid);

    if (isResubmit && existingUser) {
      batch.update(userRef, {
        fullName: input.fullName.trim().slice(0, 120),
        nip: cleanNip.slice(0, 30),
        nik: input.nik.trim().slice(0, 20),
        pangkat: input.pangkat.trim().slice(0, 80),
        jabatan: input.jabatan.trim().slice(0, 100),
        jenjang: input.jenjang.trim().slice(0, 40),
        nomorHp: input.nomorHp.trim().slice(0, 30),
        kecamatanTugas: input.kecamatanTugas.trim().slice(0, 80),
        keterangan: input.keterangan.trim().slice(0, 500),
        approvalStatus: 'pending',
        rejectionReason: '',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(userRef, {
        uid,
        fullName: input.fullName.trim().slice(0, 120),
        email: email.trim().slice(0, 150),
        nip: cleanNip.slice(0, 30),
        nik: input.nik.trim().slice(0, 20),
        pangkat: input.pangkat.trim().slice(0, 80),
        jabatan: input.jabatan.trim().slice(0, 100),
        jenjang: input.jenjang.trim().slice(0, 40),
        nomorHp: input.nomorHp.trim().slice(0, 30),
        kecamatanTugas: input.kecamatanTugas.trim().slice(0, 80),
        photoUrl: (input.photoUrl || '').slice(0, 500),
        role: 'pengawas',
        approvalStatus: 'pending',
        rejectionReason: '',
        notifEnabled: true,
        keterangan: input.keterangan.trim().slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const oldNip = existingUser?.nip ? sanitizeId(existingUser.nip) : '';
    if (cleanNip !== oldNip) {
      batch.set(doc(db, 'nip_registry', cleanNip), {
        ownerUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    const notifRef = doc(collection(db, 'notifikasi'));
    batch.set(
      notifRef,
      buildNotifDoc(
        'ADMIN',
        isResubmit ? 'Pengajuan Ulang Akun Pengawas' : 'Pendaftaran Pengawas Baru',
        `${input.fullName.trim()} (NIP: ${cleanNip}) mengajukan verifikasi akun pengawas sekolah.`,
        'pendaftaran',
      ),
    );

    const auditRef = doc(collection(db, 'audit_log'));
    batch.set(
      auditRef,
      buildAuditDoc(
        { uid, fullName: input.fullName.trim(), email },
        'Pendaftaran Akun Pengawas',
        'users',
        uid,
        isResubmit ? { status: 'rejected', nip: oldNip } : null,
        { nama: input.fullName.trim(), nip: cleanNip, status: 'pending' },
      ),
    );

    await batch.commit();
    const updated = await getDoc(userRef);
    return { id: updated.id, ...(updated.data() as Omit<UserProfile, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: {
    fullName: string;
    nomorHp: string;
    pangkat: string;
    jabatan: string;
    kecamatanTugas: string;
    photoUrl: string;
    notifEnabled: boolean;
  },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      fullName: updates.fullName.trim().slice(0, 120),
      nomorHp: updates.nomorHp.trim().slice(0, 30),
      pangkat: updates.pangkat.trim().slice(0, 80),
      jabatan: updates.jabatan.trim().slice(0, 100),
      kecamatanTugas: updates.kecamatanTugas.trim().slice(0, 80),
      photoUrl: updates.photoUrl.trim().slice(0, 500),
      notifEnabled: Boolean(updates.notifEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

// ------------------------------------------------------------------
// Admin Approval Workflow (Global account + active period record)
// ------------------------------------------------------------------
export async function approveUserAccount(
  actor: UserProfile,
  targetUser: UserProfile,
  periodId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', targetUser.uid);
    batch.update(userRef, {
      approvalStatus: 'active',
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    });

    const pengawasRef = periodDoc(periodId, 'pengawas', targetUser.uid);
    const existingPengawas = await getDoc(pengawasRef);
    if (existingPengawas.exists()) {
      batch.update(pengawasRef, {
        periodId,
        userId: targetUser.uid,
        nama: targetUser.fullName.slice(0, 120),
        nip: (targetUser.nip || '-').slice(0, 30),
        pangkat: targetUser.pangkat.slice(0, 80),
        jabatan: targetUser.jabatan.slice(0, 100),
        jenjang: (targetUser.jenjang || 'SMP').slice(0, 40),
        email: targetUser.email.slice(0, 150),
        nomorHp: targetUser.nomorHp.slice(0, 30),
        kecamatanTugas: targetUser.kecamatanTugas.slice(0, 80),
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(pengawasRef, {
        periodId,
        userId: targetUser.uid,
        nip: (targetUser.nip || '-').slice(0, 30),
        nama: targetUser.fullName.slice(0, 120),
        pangkat: targetUser.pangkat.slice(0, 80),
        jabatan: targetUser.jabatan.slice(0, 100),
        jenjang: (targetUser.jenjang || 'SMP').slice(0, 40),
        email: targetUser.email.slice(0, 150),
        nomorHp: targetUser.nomorHp.slice(0, 30),
        kecamatanTugas: targetUser.kecamatanTugas.slice(0, 80),
        status: 'active',
        keterangan: targetUser.keterangan.slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (isValidAuthEmail(targetUser.email)) {
      const emailHash = await hashEmailKey(targetUser.email);
      const authRef = doc(db, 'authorized_emails', emailHash);
      const authSnap = await getDoc(authRef);
      const authFields = buildAuthorizedEmailFields({
        emailHash,
        email: targetUser.email,
        periodId,
        pengawasId: targetUser.uid,
        nip: targetUser.nip,
        nama: targetUser.fullName,
        pangkat: targetUser.pangkat,
        jabatan: targetUser.jabatan,
        jenjang: targetUser.jenjang || 'SMP',
        nomorHp: targetUser.nomorHp,
        kecamatanTugas: targetUser.kecamatanTugas,
        keterangan: targetUser.keterangan,
        status: 'active',
        linkedUid: targetUser.uid,
      });
      if (authSnap.exists()) {
        batch.update(authRef, {
          periodId: authFields.periodId,
          pengawasId: authFields.pengawasId,
          nip: authFields.nip,
          nama: authFields.nama,
          pangkat: authFields.pangkat,
          jabatan: authFields.jabatan,
          jenjang: authFields.jenjang,
          nomorHp: authFields.nomorHp,
          kecamatanTugas: authFields.kecamatanTugas,
          keterangan: authFields.keterangan,
          status: 'active',
          linkedUid: targetUser.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(authRef, {
          ...authFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(
      doc(collection(db, 'notifikasi')),
      buildNotifDoc(
        targetUser.uid,
        'Akun Pengawas Disetujui',
        'Selamat, pendaftaran akun Anda telah disetujui Administrator. Anda kini dapat mengakses Portal Wilayah Pengawasan SMP Kabupaten Lumajang.',
        'persetujuan',
      ),
    );

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Persetujuan Akun Pengawas',
        'users',
        targetUser.uid,
        { approvalStatus: targetUser.approvalStatus },
        { approvalStatus: 'active', nama: targetUser.fullName, nip: targetUser.nip, periodId },
      ),
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function rejectUserAccount(
  actor: UserProfile,
  targetUser: UserProfile,
  reason: string,
): Promise<void> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Alasan penolakan wajib diisi.');
  }
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      approvalStatus: 'rejected',
      rejectionReason: cleanReason.slice(0, 500),
      updatedAt: serverTimestamp(),
    });

    batch.set(
      doc(collection(db, 'notifikasi')),
      buildNotifDoc(
        targetUser.uid,
        'Pendaftaran Akun Ditolak',
        `Permohonan akun Anda ditolak dengan alasan: ${cleanReason}`,
        'penolakan',
      ),
    );

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Penolakan Akun Pengawas',
        'users',
        targetUser.uid,
        { approvalStatus: targetUser.approvalStatus },
        { approvalStatus: 'rejected', rejectionReason: cleanReason },
      ),
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function setPengawasStatus(
  actor: UserProfile,
  pengawas: Pengawas,
  nextStatus: ApprovalStatus,
  periodId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(periodDoc(periodId, 'pengawas', pengawas.id), {
      periodId,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    if (isValidAuthEmail(pengawas.email)) {
      const emailHash = await hashEmailKey(pengawas.email);
      const authRef = doc(db, 'authorized_emails', emailHash);
      const authSnap = await getDoc(authRef);
      if (authSnap.exists()) {
        batch.update(authRef, {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(authRef, {
          ...buildAuthorizedEmailFields({
            emailHash,
            email: pengawas.email,
            periodId,
            pengawasId: pengawas.id,
            nip: pengawas.nip,
            nama: pengawas.nama,
            pangkat: pengawas.pangkat,
            jabatan: pengawas.jabatan,
            jenjang: pengawas.jenjang,
            nomorHp: pengawas.nomorHp,
            kecamatanTugas: pengawas.kecamatanTugas,
            keterangan: pengawas.keterangan,
            status: nextStatus,
            linkedUid: pengawas.userId || '',
          }),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (pengawas.userId) {
      const userSnap = await getDoc(doc(db, 'users', pengawas.userId));
      if (userSnap.exists()) {
        batch.update(doc(db, 'users', pengawas.userId), {
          approvalStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(
        doc(collection(db, 'notifikasi')),
        buildNotifDoc(
          pengawas.userId,
          nextStatus === 'active' ? 'Akun Diaktifkan Kembali' : 'Akun Dinonaktifkan',
          nextStatus === 'active'
            ? 'Akun pengawas Anda telah diaktifkan kembali oleh Administrator.'
            : 'Akun pengawas Anda sementara dinonaktifkan oleh Administrator.',
          'sistem',
        ),
      );
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        `Ubah Status Pengawas ke ${nextStatus}`,
        'pengawas',
        pengawas.id,
        { status: pengawas.status, nama: pengawas.nama, periodId },
        { status: nextStatus, nama: pengawas.nama, periodId },
      ),
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/pengawas/${pengawas.id}`);
  }
}

/**
 * Explicit admin action to add already-approved global supervisor accounts
 * into the active period (never called automatically on period creation).
 */
export async function syncActiveUsersToPeriod(
  actor: UserProfile,
  periodId: string,
  usersList: UserProfile[],
  existingPengawas: Pengawas[],
): Promise<number> {
  const existingUserIds = new Set(existingPengawas.map((p) => p.userId).filter(Boolean));
  const candidates = usersList.filter(
    (u) => u.role === 'pengawas' && u.approvalStatus === 'active' && !existingUserIds.has(u.uid),
  );
  if (candidates.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    candidates.forEach((u) => {
      batch.set(periodDoc(periodId, 'pengawas', u.uid), {
        periodId,
        userId: u.uid,
        nip: (u.nip || '-').slice(0, 30),
        nama: u.fullName.slice(0, 120),
        pangkat: u.pangkat.slice(0, 80),
        jabatan: u.jabatan.slice(0, 100),
        jenjang: (u.jenjang || 'SMP').slice(0, 40),
        email: u.email.slice(0, 150),
        nomorHp: u.nomorHp.slice(0, 30),
        kecamatanTugas: u.kecamatanTugas.slice(0, 80),
        status: 'active',
        keterangan: u.keterangan.slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Tambahkan Akun Aktif ke Periode',
        'pengawas',
        periodId,
        null,
        { periodId, jumlahDitambahkan: candidates.length },
      ),
    );
    await batch.commit();
    return candidates.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/pengawas`);
  }
}

// ------------------------------------------------------------------
// CRUD Sekolah (Period-Isolated; NPSN as Doc ID within each period)
// ------------------------------------------------------------------
export interface SekolahInput {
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
  keterangan: string;
}

function normalizeCoords(lat: number | null, lng: number | null) {
  const validLat = typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90;
  const validLng = typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180;
  if (validLat && validLng) {
    return { latitude: lat, longitude: lng, hasCoordinates: true };
  }
  return { latitude: null, longitude: null, hasCoordinates: false };
}

export async function createSekolah(
  actor: UserProfile,
  input: SekolahInput,
  periodId: string,
): Promise<void> {
  const cleanNpsn = input.npsn.trim();
  if (!NPSN_REGEX.test(cleanNpsn)) {
    throw new Error('NPSN harus berupa 8–10 digit angka.');
  }

  const ref = periodDoc(periodId, 'sekolah', cleanNpsn);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error(
        `Sekolah dengan NPSN ${cleanNpsn} sudah terdaftar pada periode ini (${existing.data().namaSekolah}).`,
      );
    }

    const coords = normalizeCoords(input.latitude, input.longitude);
    const payload = {
      periodId,
      npsn: cleanNpsn,
      namaSekolah: input.namaSekolah.trim().slice(0, 160),
      statusSekolah: input.statusSekolah,
      alamat: input.alamat.trim().slice(0, 300),
      desa: input.desa.trim().slice(0, 100),
      kecamatan: input.kecamatan.trim().slice(0, 80),
      namaKepalaSekolah: input.namaKepalaSekolah.trim().slice(0, 120),
      nomorHp: input.nomorHp.trim().slice(0, 30),
      email: input.email.trim().slice(0, 150),
      jumlahSiswa: Math.max(0, Math.round(Number(input.jumlahSiswa) || 0)),
      ...coords,
      assignedPengawasId: '',
      assignedPengawasUid: '',
      assignedPengawasNama: '',
      assignedPeriode: '',
      statusBinaan: 'Belum Dibina' as const,
      keterangan: input.keterangan.trim().slice(0, 500),
      status: 'aktif' as const,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(ref, payload);
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(actor, 'Tambah Data Sekolah', 'sekolah', cleanNpsn, null, {
        periodId,
        npsn: cleanNpsn,
        namaSekolah: payload.namaSekolah,
        kecamatan: payload.kecamatan,
      }),
    );
    await batch.commit();
  } catch (err) {
    if (err instanceof Error && err.message.includes('sudah terdaftar')) throw err;
    handleFirestoreError(err, OperationType.CREATE, `periods/${periodId}/sekolah/${cleanNpsn}`);
  }
}

export async function updateSekolah(
  actor: UserProfile,
  existing: Sekolah,
  input: SekolahInput,
  periodId: string,
): Promise<void> {
  const coords = normalizeCoords(input.latitude, input.longitude);
  try {
    const batch = writeBatch(db);
    const ref = periodDoc(periodId, 'sekolah', existing.id);
    const nextData = {
      namaSekolah: input.namaSekolah.trim().slice(0, 160),
      statusSekolah: input.statusSekolah,
      alamat: input.alamat.trim().slice(0, 300),
      desa: input.desa.trim().slice(0, 100),
      kecamatan: input.kecamatan.trim().slice(0, 80),
      namaKepalaSekolah: input.namaKepalaSekolah.trim().slice(0, 120),
      nomorHp: input.nomorHp.trim().slice(0, 30),
      email: input.email.trim().slice(0, 150),
      jumlahSiswa: Math.max(0, Math.round(Number(input.jumlahSiswa) || 0)),
      ...coords,
      keterangan: input.keterangan.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    };
    batch.update(ref, nextData);
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Ubah Data Sekolah',
        'sekolah',
        existing.id,
        { periodId, namaSekolah: existing.namaSekolah, kecamatan: existing.kecamatan, statusSekolah: existing.statusSekolah },
        { periodId, namaSekolah: nextData.namaSekolah, kecamatan: nextData.kecamatan, statusSekolah: nextData.statusSekolah },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/sekolah/${existing.id}`);
  }
}

export async function deleteSekolah(
  actor: UserProfile,
  sekolah: Sekolah,
  periodId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(periodDoc(periodId, 'sekolah', sekolah.id));
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Hapus Data Sekolah',
        'sekolah',
        sekolah.id,
        { periodId, npsn: sekolah.npsn, namaSekolah: sekolah.namaSekolah, kecamatan: sekolah.kecamatan },
        null,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}/sekolah/${sekolah.id}`);
  }
}

export interface SekolahImportRow extends SekolahInput {
  hasStatusValue?: boolean;
}

export async function importSekolahBatch(
  actor: UserProfile,
  rows: SekolahImportRow[],
  periodId: string,
  options: { updateExisting?: boolean } = {},
): Promise<{ imported: number; updated: number; skipped: string[] }> {
  const updateExisting = options.updateExisting ?? true;
  const skipped: string[] = [];
  let imported = 0;
  let updated = 0;

  const chunkSize = 150;
  const existingIds = new Set<string>();
  const existingSnap = await getDocs(query(periodCol(periodId, 'sekolah'), limit(1000)));
  existingSnap.forEach((d) => existingIds.add(d.id));
  const processedInFile = new Set<string>();

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    let batchImported = 0;
    let batchUpdated = 0;

    for (const row of chunk) {
      const cleanNpsn = String(row.npsn || '').trim();
      if (!NPSN_REGEX.test(cleanNpsn)) {
        skipped.push(`${row.namaSekolah || 'Baris tanpa nama'} (NPSN tidak valid: ${cleanNpsn || '-'})`);
        continue;
      }
      if (processedInFile.has(cleanNpsn)) {
        skipped.push(`${row.namaSekolah || cleanNpsn} (NPSN ${cleanNpsn} duplikat di dalam berkas)`);
        continue;
      }
      processedInFile.add(cleanNpsn);

      const cleanNama = String(row.namaSekolah || '').trim().slice(0, 160);
      const cleanAlamat = String(row.alamat || '').trim().slice(0, 300);
      const cleanDesa = String(row.desa || '').trim().slice(0, 100);
      const cleanKecamatan = String(row.kecamatan || '').trim().slice(0, 80);
      const cleanKepsek = String(row.namaKepalaSekolah || '').trim().slice(0, 120);
      const cleanNoHp = String(row.nomorHp || '').trim().slice(0, 30);
      const cleanEmail = String(row.email || '').trim().slice(0, 150);
      const cleanKet = String(row.keterangan || '').trim().slice(0, 500);
      const cleanSiswa = Math.min(50000, Math.max(0, Math.round(Number(row.jumlahSiswa) || 0)));
      const coords = normalizeCoords(row.latitude, row.longitude);

      if (existingIds.has(cleanNpsn)) {
        if (!updateExisting) {
          skipped.push(`${cleanNama || cleanNpsn} (NPSN ${cleanNpsn} sudah terdaftar)`);
          continue;
        }
        // Safe partial update: never touch assignedPengawas*, statusBinaan, status, periodId, npsn, createdAt
        // and never overwrite populated fields with blank Excel cells.
        const updatePayload: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (cleanNama.length >= 2) updatePayload.namaSekolah = cleanNama;
        if (row.hasStatusValue !== false) {
          updatePayload.statusSekolah = row.statusSekolah === 'Swasta' ? 'Swasta' : 'Negeri';
        }
        if (cleanAlamat) updatePayload.alamat = cleanAlamat;
        if (cleanDesa) updatePayload.desa = cleanDesa;
        if (cleanKecamatan.length >= 2) updatePayload.kecamatan = cleanKecamatan;
        if (cleanKepsek) updatePayload.namaKepalaSekolah = cleanKepsek;
        if (cleanNoHp) updatePayload.nomorHp = cleanNoHp;
        if (cleanEmail) updatePayload.email = cleanEmail;
        if (cleanSiswa > 0) updatePayload.jumlahSiswa = cleanSiswa;
        if (cleanKet) updatePayload.keterangan = cleanKet;
        if (coords.hasCoordinates) {
          updatePayload.latitude = coords.latitude;
          updatePayload.longitude = coords.longitude;
          updatePayload.hasCoordinates = true;
        }

        if (Object.keys(updatePayload).length <= 1) {
          skipped.push(`${cleanNama || cleanNpsn} (tidak ada data baru untuk dilengkapi)`);
          continue;
        }

        batch.update(periodDoc(periodId, 'sekolah', cleanNpsn), updatePayload);
        batchUpdated++;
        updated++;
        continue;
      }

      if (cleanNama.length < 2 || cleanKecamatan.length < 2) {
        skipped.push(`${cleanNama || cleanNpsn} (nama sekolah atau kecamatan kosong)`);
        continue;
      }

      existingIds.add(cleanNpsn);
      batch.set(periodDoc(periodId, 'sekolah', cleanNpsn), {
        periodId,
        npsn: cleanNpsn,
        namaSekolah: cleanNama,
        statusSekolah: row.statusSekolah === 'Swasta' ? 'Swasta' : 'Negeri',
        alamat: cleanAlamat,
        desa: cleanDesa,
        kecamatan: cleanKecamatan,
        namaKepalaSekolah: cleanKepsek,
        nomorHp: cleanNoHp,
        email: cleanEmail,
        jumlahSiswa: cleanSiswa,
        ...coords,
        assignedPengawasId: '',
        assignedPengawasUid: '',
        assignedPengawasNama: '',
        assignedPeriode: '',
        statusBinaan: 'Belum Dibina',
        keterangan: cleanKet,
        status: 'aktif',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batchImported++;
      imported++;
    }

    if (batchImported + batchUpdated > 0) {
      batch.set(
        doc(collection(db, 'audit_log')),
        buildAuditDoc(actor, 'Import Excel Data Sekolah', 'sekolah', periodId, null, {
          periodId,
          jumlahDitambah: batchImported,
          jumlahDiperbarui: batchUpdated,
          modeUpdateExisting: updateExisting,
        }),
      );
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/sekolah`);
      }
    }
  }

  return { imported, updated, skipped };
}

// ------------------------------------------------------------------
// CRUD Pengawas (Period-Isolated)
// ------------------------------------------------------------------
export interface PengawasInput {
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
}

export async function createPengawas(
  actor: UserProfile,
  input: PengawasInput,
  periodId: string,
): Promise<void> {
  const cleanNip = sanitizeId(input.nip);
  if (!cleanNip) throw new Error('NIP wajib diisi.');
  try {
    const ref = doc(periodCol(periodId, 'pengawas'));
    const batch = writeBatch(db);
    const data = {
      periodId,
      userId: '',
      nip: cleanNip.slice(0, 30),
      nama: input.nama.trim().slice(0, 120),
      pangkat: input.pangkat.trim().slice(0, 80),
      jabatan: input.jabatan.trim().slice(0, 100),
      jenjang: (input.jenjang || 'SMP').trim().slice(0, 40),
      email: input.email.trim().slice(0, 150),
      nomorHp: input.nomorHp.trim().slice(0, 30),
      kecamatanTugas: input.kecamatanTugas.trim().slice(0, 80),
      status: input.status,
      keterangan: input.keterangan.trim().slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(ref, data);

    if (isValidAuthEmail(data.email)) {
      const emailHash = await hashEmailKey(data.email);
      const authRef = doc(db, 'authorized_emails', emailHash);
      const authSnap = await getDoc(authRef);
      const authFields = buildAuthorizedEmailFields({
        emailHash,
        email: data.email,
        periodId,
        pengawasId: ref.id,
        nip: data.nip,
        nama: data.nama,
        pangkat: data.pangkat,
        jabatan: data.jabatan,
        jenjang: data.jenjang,
        nomorHp: data.nomorHp,
        kecamatanTugas: data.kecamatanTugas,
        keterangan: data.keterangan,
        status: data.status,
        linkedUid: authSnap.exists() ? String(authSnap.data().linkedUid || '') : '',
      });
      if (authSnap.exists()) {
        batch.update(authRef, {
          periodId: authFields.periodId,
          pengawasId: authFields.pengawasId,
          nip: authFields.nip,
          nama: authFields.nama,
          pangkat: authFields.pangkat,
          jabatan: authFields.jabatan,
          jenjang: authFields.jenjang,
          nomorHp: authFields.nomorHp,
          kecamatanTugas: authFields.kecamatanTugas,
          keterangan: authFields.keterangan,
          status: authFields.status,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(authRef, {
          ...authFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(actor, 'Tambah Data Pengawas', 'pengawas', ref.id, null, {
        periodId,
        nip: data.nip,
        nama: data.nama,
      }),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `periods/${periodId}/pengawas`);
  }
}

export async function updatePengawas(
  actor: UserProfile,
  existing: Pengawas,
  input: PengawasInput,
  periodId: string,
): Promise<void> {
  const cleanNip = sanitizeId(input.nip);
  if (!cleanNip) throw new Error('NIP wajib diisi.');
  try {
    const batch = writeBatch(db);
    const ref = periodDoc(periodId, 'pengawas', existing.id);
    const nextData = {
      periodId,
      nip: cleanNip.slice(0, 30),
      nama: input.nama.trim().slice(0, 120),
      pangkat: input.pangkat.trim().slice(0, 80),
      jabatan: input.jabatan.trim().slice(0, 100),
      jenjang: (input.jenjang || 'SMP').trim().slice(0, 40),
      email: input.email.trim().slice(0, 150),
      nomorHp: input.nomorHp.trim().slice(0, 30),
      kecamatanTugas: input.kecamatanTugas.trim().slice(0, 80),
      status: input.status,
      keterangan: input.keterangan.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    };
    batch.update(ref, nextData);

    const oldEmailValid = isValidAuthEmail(existing.email);
    const newEmailValid = isValidAuthEmail(nextData.email);
    const oldHash = oldEmailValid ? await hashEmailKey(existing.email) : '';
    const newHash = newEmailValid ? await hashEmailKey(nextData.email) : '';

    if (oldHash && oldHash !== newHash) {
      const oldAuthRef = doc(db, 'authorized_emails', oldHash);
      const oldAuthSnap = await getDoc(oldAuthRef);
      if (oldAuthSnap.exists() && oldAuthSnap.data().pengawasId === existing.id) {
        batch.delete(oldAuthRef);
      }
    }

    if (newHash) {
      const newAuthRef = doc(db, 'authorized_emails', newHash);
      const newAuthSnap = await getDoc(newAuthRef);
      const authFields = buildAuthorizedEmailFields({
        emailHash: newHash,
        email: nextData.email,
        periodId,
        pengawasId: existing.id,
        nip: nextData.nip,
        nama: nextData.nama,
        pangkat: nextData.pangkat,
        jabatan: nextData.jabatan,
        jenjang: nextData.jenjang,
        nomorHp: nextData.nomorHp,
        kecamatanTugas: nextData.kecamatanTugas,
        keterangan: nextData.keterangan,
        status: nextData.status,
        linkedUid: existing.userId || (newAuthSnap.exists() ? String(newAuthSnap.data().linkedUid || '') : ''),
      });
      if (newAuthSnap.exists()) {
        batch.update(newAuthRef, {
          periodId: authFields.periodId,
          pengawasId: authFields.pengawasId,
          nip: authFields.nip,
          nama: authFields.nama,
          pangkat: authFields.pangkat,
          jabatan: authFields.jabatan,
          jenjang: authFields.jenjang,
          nomorHp: authFields.nomorHp,
          kecamatanTugas: authFields.kecamatanTugas,
          keterangan: authFields.keterangan,
          status: authFields.status,
          linkedUid: authFields.linkedUid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(newAuthRef, {
          ...authFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Ubah Data Pengawas',
        'pengawas',
        existing.id,
        { periodId, nip: existing.nip, nama: existing.nama, status: existing.status },
        { periodId, nip: nextData.nip, nama: nextData.nama, status: nextData.status },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/pengawas/${existing.id}`);
  }
}

export async function deletePengawas(
  actor: UserProfile,
  pengawas: Pengawas,
  periodId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(periodDoc(periodId, 'pengawas', pengawas.id));

    if (isValidAuthEmail(pengawas.email)) {
      const emailHash = await hashEmailKey(pengawas.email);
      const authRef = doc(db, 'authorized_emails', emailHash);
      const authSnap = await getDoc(authRef);
      if (authSnap.exists() && authSnap.data().pengawasId === pengawas.id) {
        batch.delete(authRef);
      }
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Hapus Data Pengawas',
        'pengawas',
        pengawas.id,
        { periodId, nip: pengawas.nip, nama: pengawas.nama },
        null,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}/pengawas/${pengawas.id}`);
  }
}

export async function importPengawasBatch(
  actor: UserProfile,
  rows: PengawasInput[],
  periodId: string,
): Promise<{ imported: number; skipped: string[] }> {
  const skipped: string[] = [];
  let imported = 0;

  const [existingSnap, authSnap] = await Promise.all([
    getDocs(query(periodCol(periodId, 'pengawas'), limit(500))),
    getDocs(query(collection(db, 'authorized_emails'), limit(500))),
  ]);
  const existingNips = new Set<string>();
  existingSnap.forEach((d) => {
    const nip = sanitizeId(String(d.data().nip || ''));
    if (nip) existingNips.add(nip);
  });
  const existingAuthMap = new Map<string, AuthorizedEmailRecord>();
  authSnap.forEach((d) => {
    existingAuthMap.set(d.id, d.data() as AuthorizedEmailRecord);
  });

  const batch = writeBatch(db);
  for (const row of rows.slice(0, 200)) {
    const cleanNip = sanitizeId(row.nip || '');
    if (!cleanNip) {
      skipped.push(`${row.nama || 'Baris tanpa nama'} (NIP kosong/tidak valid)`);
      continue;
    }
    if (existingNips.has(cleanNip)) {
      skipped.push(`${row.nama} (NIP ${cleanNip} duplikat)`);
      continue;
    }
    existingNips.add(cleanNip);
    const ref = doc(periodCol(periodId, 'pengawas'));
    const cleanEmail = String(row.email || '').trim().slice(0, 150);
    const cleanNama = String(row.nama || '').trim().slice(0, 120);
    const cleanPangkat = String(row.pangkat || '').trim().slice(0, 80);
    const cleanJabatan = String(row.jabatan || 'Pengawas Sekolah Ahli Madya').trim().slice(0, 100);
    const cleanJenjang = String(row.jenjang || 'SMP').trim().slice(0, 40);
    const cleanHp = String(row.nomorHp || '').trim().slice(0, 30);
    const cleanKec = String(row.kecamatanTugas || '').trim().slice(0, 80);
    const cleanKet = String(row.keterangan || '').trim().slice(0, 500);

    batch.set(ref, {
      periodId,
      userId: '',
      nip: cleanNip.slice(0, 30),
      nama: cleanNama,
      pangkat: cleanPangkat,
      jabatan: cleanJabatan,
      jenjang: cleanJenjang,
      email: cleanEmail,
      nomorHp: cleanHp,
      kecamatanTugas: cleanKec,
      status: 'active',
      keterangan: cleanKet,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (isValidAuthEmail(cleanEmail)) {
      const emailHash = await hashEmailKey(cleanEmail);
      const prevAuth = existingAuthMap.get(emailHash);
      const authFields = buildAuthorizedEmailFields({
        emailHash,
        email: cleanEmail,
        periodId,
        pengawasId: ref.id,
        nip: cleanNip.slice(0, 30),
        nama: cleanNama,
        pangkat: cleanPangkat,
        jabatan: cleanJabatan,
        jenjang: cleanJenjang,
        nomorHp: cleanHp,
        kecamatanTugas: cleanKec,
        keterangan: cleanKet,
        status: 'active',
        linkedUid: prevAuth?.linkedUid || '',
      });
      const authRef = doc(db, 'authorized_emails', emailHash);
      if (prevAuth) {
        batch.update(authRef, {
          periodId: authFields.periodId,
          pengawasId: authFields.pengawasId,
          nip: authFields.nip,
          nama: authFields.nama,
          pangkat: authFields.pangkat,
          jabatan: authFields.jabatan,
          jenjang: authFields.jenjang,
          nomorHp: authFields.nomorHp,
          kecamatanTugas: authFields.kecamatanTugas,
          keterangan: authFields.keterangan,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(authRef, {
          ...authFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      existingAuthMap.set(emailHash, authFields);
    }

    imported++;
  }

  if (imported > 0) {
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(actor, 'Import Excel Data Pengawas', 'pengawas', periodId, null, {
        periodId,
        jumlahDiimport: imported,
      }),
    );
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/pengawas`);
    }
  }
  return { imported, skipped };
}

// ------------------------------------------------------------------
// Pembagian Sekolah Binaan (Period-Isolated Atomic Transaction)
// ------------------------------------------------------------------
export interface AssignSchoolOptions {
  pengawas: Pengawas;
  schools: Sekolah[];
  periode: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  keterangan: string;
  allActiveAssignments: PembagianSekolah[];
}

export async function assignSingleSchoolAtomic(
  actor: UserProfile,
  sekolah: Sekolah,
  newPengawas: Pengawas,
  options: {
    periode: string;
    tanggalMulai: string;
    tanggalSelesai: string;
    keterangan: string;
    alasanPerubahan?: string;
  },
  periodId: string,
): Promise<void> {
  const schoolRef = periodDoc(periodId, 'sekolah', sekolah.id);
  const newPembagianRef = doc(periodCol(periodId, 'pembagian_sekolah'));
  const riwayatRef = doc(periodCol(periodId, 'riwayat_pembagian'));
  const auditRef = doc(collection(db, 'audit_log'));

  const activeSnap = await getDocs(
    query(
      periodCol(periodId, 'pembagian_sekolah'),
      where('sekolahId', '==', sekolah.id),
      where('status', '==', 'aktif'),
      limit(10),
    ),
  );

  try {
    await runTransaction(db, async (tx) => {
      const freshSchool = await tx.get(schoolRef);
      if (!freshSchool.exists()) {
        throw new Error('Data sekolah tidak ditemukan pada periode ini.');
      }
      const oldData = freshSchool.data() as Omit<Sekolah, 'id'>;
      const oldPengawasId = oldData.assignedPengawasId || '';
      const oldPengawasNama = oldData.assignedPengawasNama || '';
      const oldPengawasUid = oldData.assignedPengawasUid || '';

      for (const activeDoc of activeSnap.docs) {
        tx.update(activeDoc.ref, {
          status: 'arsip',
          tanggalSelesai: options.tanggalMulai,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(newPembagianRef, {
        periodId,
        sekolahId: sekolah.id,
        npsn: sekolah.npsn,
        namaSekolah: sekolah.namaSekolah,
        kecamatan: sekolah.kecamatan,
        statusSekolah: sekolah.statusSekolah,
        pengawasId: newPengawas.id,
        pengawasUid: newPengawas.userId || '',
        pengawasNama: newPengawas.nama,
        periode: options.periode,
        tanggalMulai: options.tanggalMulai,
        tanggalSelesai: options.tanggalSelesai || '',
        status: 'aktif',
        keterangan: options.keterangan.trim().slice(0, 500),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(schoolRef, {
        periodId,
        assignedPengawasId: newPengawas.id,
        assignedPengawasUid: newPengawas.userId || '',
        assignedPengawasNama: newPengawas.nama,
        assignedPeriode: options.periode,
        statusBinaan: 'Sudah Dibina',
        updatedAt: serverTimestamp(),
      });

      tx.set(riwayatRef, {
        periodId,
        pembagianId: newPembagianRef.id,
        sekolahId: sekolah.id,
        namaSekolah: sekolah.namaSekolah,
        npsn: sekolah.npsn,
        periode: options.periode,
        pengawasLamaId: oldPengawasId,
        pengawasLamaNama: oldPengawasNama || '-',
        pengawasLamaUid: oldPengawasUid,
        pengawasBaruId: newPengawas.id,
        pengawasBaruNama: newPengawas.nama,
        pengawasBaruUid: newPengawas.userId || '',
        tanggalPerubahan: serverTimestamp(),
        alasanPerubahan: (
          options.alasanPerubahan ||
          options.keterangan ||
          (oldPengawasId ? 'Pemindahan pengawas binaan' : 'Penetapan awal pengawas binaan')
        ).slice(0, 500),
        userId: actor.uid,
        userNama: actor.fullName.slice(0, 120),
      });

      tx.set(
        auditRef,
        buildAuditDoc(
          actor,
          oldPengawasId ? 'Pemindahan Sekolah Binaan' : 'Pembagian Sekolah Binaan',
          'pembagian_sekolah',
          newPembagianRef.id,
          { periodId, sekolah: sekolah.namaSekolah, pengawas: oldPengawasNama || 'Belum ada', periode: options.periode },
          { periodId, sekolah: sekolah.namaSekolah, pengawas: newPengawas.nama, periode: options.periode },
        ),
      );
    });

    const notifBatch = writeBatch(db);
    let hasNotif = false;
    if (newPengawas.userId) {
      notifBatch.set(
        doc(collection(db, 'notifikasi')),
        buildNotifDoc(
          newPengawas.userId,
          'Penugasan Sekolah Binaan Baru',
          `${sekolah.namaSekolah} (Kec. ${sekolah.kecamatan}) telah ditetapkan sebagai sekolah binaan Anda untuk periode ${options.periode}.`,
          'pembagian',
        ),
      );
      hasNotif = true;
    }
    if (sekolah.assignedPengawasUid && sekolah.assignedPengawasUid !== newPengawas.userId) {
      notifBatch.set(
        doc(collection(db, 'notifikasi')),
        buildNotifDoc(
          sekolah.assignedPengawasUid,
          'Perubahan Sekolah Binaan',
          `${sekolah.namaSekolah} dipindahkan ke pengawas ${newPengawas.nama} untuk periode ${options.periode}.`,
          'pembagian',
        ),
      );
      hasNotif = true;
    }
    if (hasNotif) await notifBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/pembagian_sekolah/${sekolah.id}`);
  }
}

export async function assignMultipleSchools(
  actor: UserProfile,
  opts: AssignSchoolOptions,
  periodId: string,
): Promise<number> {
  let count = 0;
  for (const sekolah of opts.schools) {
    await assignSingleSchoolAtomic(
      actor,
      sekolah,
      opts.pengawas,
      {
        periode: opts.periode,
        tanggalMulai: opts.tanggalMulai,
        tanggalSelesai: opts.tanggalSelesai,
        keterangan: opts.keterangan,
      },
      periodId,
    );
    count++;
  }
  return count;
}

export async function unassignSchoolAtomic(
  actor: UserProfile,
  sekolah: Sekolah,
  periode: string,
  alasan: string,
  periodId: string,
): Promise<void> {
  const activeSnap = await getDocs(
    query(
      periodCol(periodId, 'pembagian_sekolah'),
      where('sekolahId', '==', sekolah.id),
      where('status', '==', 'aktif'),
      limit(10),
    ),
  );
  const today = new Date().toISOString().slice(0, 10);

  try {
    const batch = writeBatch(db);
    for (const d of activeSnap.docs) {
      batch.update(d.ref, {
        status: 'arsip',
        tanggalSelesai: today,
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(periodDoc(periodId, 'sekolah', sekolah.id), {
      periodId,
      assignedPengawasId: '',
      assignedPengawasUid: '',
      assignedPengawasNama: '',
      assignedPeriode: '',
      statusBinaan: 'Belum Dibina',
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(periodCol(periodId, 'riwayat_pembagian')), {
      periodId,
      pembagianId: activeSnap.docs[0]?.id || sekolah.id,
      sekolahId: sekolah.id,
      namaSekolah: sekolah.namaSekolah,
      npsn: sekolah.npsn,
      periode,
      pengawasLamaId: sekolah.assignedPengawasId,
      pengawasLamaNama: sekolah.assignedPengawasNama || '-',
      pengawasLamaUid: sekolah.assignedPengawasUid || '',
      pengawasBaruId: '',
      pengawasBaruNama: 'Belum Dibina',
      pengawasBaruUid: '',
      tanggalPerubahan: serverTimestamp(),
      alasanPerubahan: (alasan || 'Pencabutan sementara penugasan pengawas').slice(0, 500),
      userId: actor.uid,
      userNama: actor.fullName.slice(0, 120),
    });

    if (sekolah.assignedPengawasUid) {
      batch.set(
        doc(collection(db, 'notifikasi')),
        buildNotifDoc(
          sekolah.assignedPengawasUid,
          'Pengarsipan Penugasan Sekolah',
          `Penugasan ${sekolah.namaSekolah} pada periode ${periode} telah diarsipkan oleh Administrator. Alasan: ${alasan || '-'}`,
          'pembagian',
        ),
      );
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Pencabutan / Arsip Pembagian Sekolah',
        'pembagian_sekolah',
        sekolah.id,
        { periodId, sekolah: sekolah.namaSekolah, pengawas: sekolah.assignedPengawasNama },
        { periodId, sekolah: sekolah.namaSekolah, pengawas: 'Belum Dibina', alasan },
      ),
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/pembagian_sekolah/${sekolah.id}`);
  }
}

// ------------------------------------------------------------------
// Pengumuman (Period-Isolated)
// ------------------------------------------------------------------
export const MAX_PENGUMUMAN_LINKS = 5;

function normalizePengumumanLinks(links?: PengumumanLink[]): PengumumanLink[] {
  if (!links || links.length === 0) return [];
  const result: PengumumanLink[] = [];
  for (const item of links) {
    const url = (item.url || '').trim();
    const label = (item.label || '').trim().slice(0, 120);
    if (!url) continue;
    if (!/^https?:\/\/\S+/i.test(url)) {
      throw new Error('Setiap alamat tautan harus diawali dengan https:// atau http://');
    }
    if (url.length < 8 || url.length > 1000) {
      throw new Error('Panjang alamat tautan maksimal 1.000 karakter.');
    }
    result.push({ label, url });
    if (result.length >= MAX_PENGUMUMAN_LINKS) break;
  }
  return result;
}

export async function savePengumuman(
  actor: UserProfile,
  input: {
    id?: string;
    judul: string;
    isi: string;
    tanggalPublikasi: string;
    status: AnnouncementStatus;
    tautan?: PengumumanLink[];
  },
  activePengawasList: Pengawas[],
  periodId: string,
): Promise<void> {
  const cleanLinks = normalizePengumumanLinks(input.tautan);
  try {
    const batch = writeBatch(db);
    const ref = input.id
      ? periodDoc(periodId, 'pengumuman', input.id)
      : doc(periodCol(periodId, 'pengumuman'));

    if (input.id) {
      batch.update(ref, {
        periodId,
        judul: input.judul.trim().slice(0, 160),
        isi: input.isi.trim().slice(0, 4000),
        tanggalPublikasi: input.tanggalPublikasi,
        status: input.status,
        tautan: cleanLinks,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        periodId,
        judul: input.judul.trim().slice(0, 160),
        isi: input.isi.trim().slice(0, 4000),
        tanggalPublikasi: input.tanggalPublikasi,
        status: input.status,
        tautan: cleanLinks,
        pembuatNama: actor.fullName.slice(0, 120),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!input.id && input.status === 'dipublikasikan') {
      for (const p of activePengawasList.slice(0, 60)) {
        if (p.userId && p.status === 'active') {
          batch.set(
            doc(collection(db, 'notifikasi')),
            buildNotifDoc(
              p.userId,
              `Pengumuman: ${input.judul.trim()}`,
              input.isi.trim().slice(0, 200),
              'pengumuman',
            ),
          );
        }
      }
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        input.id ? 'Ubah Pengumuman' : 'Buat Pengumuman Baru',
        'pengumuman',
        ref.id,
        null,
        { periodId, judul: input.judul.trim(), status: input.status, jumlahTautan: cleanLinks.length },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `periods/${periodId}/pengumuman`);
  }
}

export async function deletePengumuman(
  actor: UserProfile,
  item: Pengumuman,
  periodId: string,
): Promise<void> {
  try {
    await deleteDoc(periodDoc(periodId, 'pengumuman', item.id));
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(actor, 'Hapus Pengumuman', 'pengumuman', item.id, { periodId, judul: item.judul }, null),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `periods/${periodId}/pengumuman/${item.id}`);
  }
}

// ------------------------------------------------------------------
// Permohonan Pengawas (Period-Isolated)
// ------------------------------------------------------------------
export async function createPermohonan(
  actor: UserProfile,
  input: {
    jenis: RequestType;
    sekolahId: string;
    namaSekolah: string;
    judul: string;
    pesan: string;
  },
  periodId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const ref = doc(periodCol(periodId, 'permohonan'));
    batch.set(ref, {
      periodId,
      userId: actor.uid,
      userNama: actor.fullName.slice(0, 120),
      jenis: input.jenis,
      sekolahId: input.sekolahId.slice(0, 128),
      namaSekolah: input.namaSekolah.slice(0, 160),
      judul: input.judul.trim().slice(0, 160),
      pesan: input.pesan.trim().slice(0, 1000),
      status: 'menunggu',
      tanggapanAdmin: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(collection(db, 'notifikasi')),
      buildNotifDoc(
        'ADMIN',
        `Permohonan Baru dari ${actor.fullName}`,
        `${input.judul.trim()}`,
        'permohonan',
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `periods/${periodId}/permohonan`);
  }
}

export async function respondPermohonan(
  actor: UserProfile,
  item: Permohonan,
  status: RequestStatus,
  tanggapan: string,
  periodId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(periodDoc(periodId, 'permohonan', item.id), {
      status,
      tanggapanAdmin: tanggapan.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(collection(db, 'notifikasi')),
      buildNotifDoc(
        item.userId,
        status === 'disetujui' ? 'Permohonan Disetujui' : 'Permohonan Ditolak',
        `Permohonan "${item.judul}" telah ${status}. Tanggapan: ${tanggapan.trim() || '-'}`,
        'permohonan',
      ),
    );
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        `Tanggapi Permohonan (${status})`,
        'permohonan',
        item.id,
        { periodId, status: item.status, judul: item.judul },
        { periodId, status, tanggapanAdmin: tanggapan.trim() },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `periods/${periodId}/permohonan/${item.id}`);
  }
}

// ------------------------------------------------------------------
// Notifikasi & Settings (GLOBAL)
// ------------------------------------------------------------------
export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifikasi', id), { statusBaca: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifikasi/${id}`);
  }
}

export async function markAllNotificationsRead(items: Notifikasi[]): Promise<void> {
  const unread = items.filter((n) => !n.statusBaca);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    unread.slice(0, 100).forEach((n) => {
      batch.update(doc(db, 'notifikasi', n.id), { statusBaca: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifikasi');
  }
}

export async function fetchActivePeriode(): Promise<string> {
  const state = await fetchActivePeriodState();
  return state.activePeriodName;
}

export async function saveActivePeriode(actor: UserProfile, periode: string): Promise<void> {
  const cleanPeriode = periode.trim().slice(0, 40);
  if (!cleanPeriode) {
    throw new Error('Nama periode tidak boleh kosong.');
  }
  const periodId = toPeriodId(cleanPeriode);
  try {
    const ref = doc(db, 'periods', periodId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await createPeriod(actor, cleanPeriode, true);
      return;
    }
    await activatePeriod(actor, {
      id: snap.id,
      ...(snap.data() as Omit<SupervisionPeriod, 'id'>),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/periode_aktif');
  }
}

export async function fetchCustomPeriodes(): Promise<string[]> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'periode_list'));
    if (!snap.exists()) return [];
    const raw = String(snap.data().value || '');
    return raw
      .split('|')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.length <= 40);
  } catch {
    return [];
  }
}

export async function saveCustomPeriodes(
  actor: UserProfile,
  list: string[],
): Promise<string[]> {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const clean = item.replace(/\|/g, ' ').trim().slice(0, 40);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    unique.push(clean);
  }
  const encoded = unique.join('|');
  if (encoded.length > 200) {
    throw new Error('Daftar periode tambahan sudah mencapai batas maksimal.');
  }
  try {
    await setDoc(doc(db, 'settings', 'periode_list'), {
      key: 'periode_list',
      value: encoded,
      label: 'Daftar Periode Pengawasan Tambahan',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    return unique;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/periode_list');
  }
}

export async function fetchPortalUrl(): Promise<string> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'portal_url'));
    if (!snap.exists()) return '';
    return String(snap.data().value || '').trim();
  } catch {
    return '';
  }
}

export async function savePortalUrl(actor: UserProfile, urlRaw: string): Promise<string> {
  const cleaned = urlRaw.trim().replace(/\/+$/, '').slice(0, 200);
  if (cleaned && !/^https?:\/\//i.test(cleaned)) {
    throw new Error('Alamat tautan harus diawali dengan https:// atau http://');
  }
  try {
    await setDoc(doc(db, 'settings', 'portal_url'), {
      key: 'portal_url',
      value: cleaned,
      label: 'Tautan Resmi Portal Pengawas Sekolah',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(
        actor,
        'Ubah Tautan Akses Pengawas',
        'settings',
        'portal_url',
        null,
        { url: cleaned },
      ),
    );
    return cleaned;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/portal_url');
  }
}

// ------------------------------------------------------------------
// Pull Data from Previous Period & Import Pembagian Excel
// ------------------------------------------------------------------
export async function fetchPeriodSchools(periodId: string): Promise<Sekolah[]> {
  try {
    const snap = await getDocs(query(periodCol(periodId, 'sekolah'), limit(1000)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Sekolah, 'id'>) }))
      .sort((a, b) => a.namaSekolah.localeCompare(b.namaSekolah));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/sekolah`);
  }
}

export async function fetchPeriodPengawas(periodId: string): Promise<Pengawas[]> {
  try {
    const snap = await getDocs(query(periodCol(periodId, 'pengawas'), limit(500)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Pengawas, 'id'>) }))
      .sort((a, b) => a.nama.localeCompare(b.nama));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/pengawas`);
  }
}

export async function fetchPeriodAssignments(periodId: string): Promise<PembagianSekolah[]> {
  try {
    const snap = await getDocs(
      query(periodCol(periodId, 'pembagian_sekolah'), where('status', '==', 'aktif'), limit(1000)),
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PembagianSekolah, 'id'>) }))
      .sort((a, b) => a.namaSekolah.localeCompare(b.namaSekolah));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `periods/${periodId}/pembagian_sekolah`);
  }
}

export async function pullSekolahFromPeriod(
  actor: UserProfile,
  sourcePeriodId: string,
  sourcePeriodName: string,
  targetPeriodId: string,
  options: { updateExisting?: boolean } = {},
): Promise<{ imported: number; updated: number; skipped: string[] }> {
  if (sourcePeriodId === targetPeriodId) {
    throw new Error('Periode sumber tidak boleh sama dengan periode aktif.');
  }
  const sourceSchools = await fetchPeriodSchools(sourcePeriodId);
  const rows: SekolahImportRow[] = sourceSchools.map((s) => ({
    npsn: s.npsn,
    namaSekolah: s.namaSekolah,
    statusSekolah: s.statusSekolah,
    hasStatusValue: true,
    alamat: s.alamat,
    desa: s.desa,
    kecamatan: s.kecamatan,
    namaKepalaSekolah: s.namaKepalaSekolah,
    nomorHp: s.nomorHp,
    email: s.email,
    jumlahSiswa: s.jumlahSiswa || 0,
    latitude: s.hasCoordinates ? s.latitude : null,
    longitude: s.hasCoordinates ? s.longitude : null,
    keterangan: s.keterangan,
  }));

  const result = await importSekolahBatch(actor, rows, targetPeriodId, {
    updateExisting: options.updateExisting ?? false,
  });

  if (result.imported + result.updated > 0) {
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(
        actor,
        'Tarik Data Sekolah dari Periode',
        'sekolah',
        targetPeriodId,
        { sourcePeriodId, sourcePeriodName },
        {
          targetPeriodId,
          jumlahDitambah: result.imported,
          jumlahDiperbarui: result.updated,
        },
      ),
    );
  }
  return result;
}

export async function pullPengawasFromPeriod(
  actor: UserProfile,
  sourcePeriodId: string,
  sourcePeriodName: string,
  targetPeriodId: string,
  options: { updateExisting?: boolean } = {},
): Promise<{ imported: number; updated: number; skipped: string[] }> {
  if (sourcePeriodId === targetPeriodId) {
    throw new Error('Periode sumber tidak boleh sama dengan periode aktif.');
  }
  const updateExisting = options.updateExisting ?? false;
  const skipped: string[] = [];
  let imported = 0;
  let updated = 0;

  const [sourcePengawas, targetSnap, authSnap] = await Promise.all([
    fetchPeriodPengawas(sourcePeriodId),
    getDocs(query(periodCol(targetPeriodId, 'pengawas'), limit(500))),
    getDocs(query(collection(db, 'authorized_emails'), limit(500))),
  ]);

  const targetByNip = new Map<string, { id: string; data: Omit<Pengawas, 'id'> }>();
  targetSnap.forEach((d) => {
    const data = d.data() as Omit<Pengawas, 'id'>;
    const clean = sanitizeId(data.nip || '');
    if (clean) targetByNip.set(clean, { id: d.id, data });
  });

  const existingAuthMap = new Map<string, AuthorizedEmailRecord>();
  authSnap.forEach((d) => {
    existingAuthMap.set(d.id, d.data() as AuthorizedEmailRecord);
  });

  const chunkSize = 150;
  for (let i = 0; i < sourcePengawas.length; i += chunkSize) {
    const chunk = sourcePengawas.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    let batchOps = 0;

    for (const p of chunk) {
      const cleanNip = sanitizeId(p.nip || '');
      if (!cleanNip) {
        skipped.push(`${p.nama || 'Pengawas'} (NIP kosong/tidak valid)`);
        continue;
      }

      const existingTarget = targetByNip.get(cleanNip);
      const cleanEmail = String(p.email || '').trim().slice(0, 150);
      const cleanNama = String(p.nama || '').trim().slice(0, 120);
      const cleanPangkat = String(p.pangkat || '').trim().slice(0, 80);
      const cleanJabatan = String(p.jabatan || 'Pengawas Sekolah Ahli Madya').trim().slice(0, 100);
      const cleanJenjang = String(p.jenjang || 'SMP').trim().slice(0, 40);
      const cleanHp = String(p.nomorHp || '').trim().slice(0, 30);
      const cleanKec = String(p.kecamatanTugas || '').trim().slice(0, 80);
      const cleanKet = String(p.keterangan || '').trim().slice(0, 500);
      let targetPengawasId = existingTarget?.id || '';
      let linkedUid = p.userId || existingTarget?.data.userId || '';

      if (existingTarget) {
        if (!updateExisting) {
          skipped.push(`${cleanNama || cleanNip} (NIP ${cleanNip} sudah ada)`);
          continue;
        }
        batch.update(periodDoc(targetPeriodId, 'pengawas', existingTarget.id), {
          periodId: targetPeriodId,
          nama: cleanNama || existingTarget.data.nama,
          pangkat: cleanPangkat || existingTarget.data.pangkat,
          jabatan: cleanJabatan || existingTarget.data.jabatan,
          jenjang: cleanJenjang || existingTarget.data.jenjang,
          email: cleanEmail || existingTarget.data.email,
          nomorHp: cleanHp || existingTarget.data.nomorHp,
          kecamatanTugas: cleanKec || existingTarget.data.kecamatanTugas,
          status: p.status,
          keterangan: cleanKet || existingTarget.data.keterangan,
          ...(linkedUid && !existingTarget.data.userId ? { userId: linkedUid } : {}),
          updatedAt: serverTimestamp(),
        });
        updated++;
        batchOps++;
      } else {
        const newRef = doc(periodCol(targetPeriodId, 'pengawas'));
        targetPengawasId = newRef.id;
        batch.set(newRef, {
          periodId: targetPeriodId,
          userId: linkedUid,
          nip: cleanNip.slice(0, 30),
          nama: cleanNama,
          pangkat: cleanPangkat,
          jabatan: cleanJabatan,
          jenjang: cleanJenjang,
          email: cleanEmail,
          nomorHp: cleanHp,
          kecamatanTugas: cleanKec,
          status: p.status,
          keterangan: cleanKet,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        targetByNip.set(cleanNip, {
          id: targetPengawasId,
          data: {
            userId: linkedUid,
            nip: cleanNip.slice(0, 30),
            nama: cleanNama,
            pangkat: cleanPangkat,
            jabatan: cleanJabatan,
            jenjang: cleanJenjang,
            email: cleanEmail,
            nomorHp: cleanHp,
            kecamatanTugas: cleanKec,
            status: p.status,
            keterangan: cleanKet,
          },
        });
        imported++;
        batchOps++;
      }

      if (isValidAuthEmail(cleanEmail) && p.status === 'active') {
        const emailHash = await hashEmailKey(cleanEmail);
        const prevAuth = existingAuthMap.get(emailHash);
        const authFields = buildAuthorizedEmailFields({
          emailHash,
          email: cleanEmail,
          periodId: targetPeriodId,
          pengawasId: targetPengawasId,
          nip: cleanNip.slice(0, 30),
          nama: cleanNama,
          pangkat: cleanPangkat,
          jabatan: cleanJabatan,
          jenjang: cleanJenjang,
          nomorHp: cleanHp,
          kecamatanTugas: cleanKec,
          keterangan: cleanKet,
          status: 'active',
          linkedUid: linkedUid || prevAuth?.linkedUid || '',
        });
        const authRef = doc(db, 'authorized_emails', emailHash);
        if (prevAuth) {
          batch.update(authRef, {
            periodId: authFields.periodId,
            pengawasId: authFields.pengawasId,
            nip: authFields.nip,
            nama: authFields.nama,
            pangkat: authFields.pangkat,
            jabatan: authFields.jabatan,
            jenjang: authFields.jenjang,
            nomorHp: authFields.nomorHp,
            kecamatanTugas: authFields.kecamatanTugas,
            keterangan: authFields.keterangan,
            status: 'active',
            linkedUid: authFields.linkedUid,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(authRef, {
            ...authFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        existingAuthMap.set(emailHash, authFields);
      }
    }

    if (batchOps > 0) {
      batch.set(
        doc(collection(db, 'audit_log')),
        buildAuditDoc(
          actor,
          'Tarik Data Pengawas dari Periode',
          'pengawas',
          targetPeriodId,
          { sourcePeriodId, sourcePeriodName },
          { targetPeriodId, jumlahDitambah: imported, jumlahDiperbarui: updated },
        ),
      );
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `periods/${targetPeriodId}/pengawas`);
      }
    }
  }

  return { imported, updated, skipped };
}

export interface PembagianImportRow {
  npsn: string;
  namaSekolah?: string;
  nipPengawas: string;
  namaPengawas?: string;
  tanggalMulai: string;
  tanggalSelesai?: string;
  keterangan?: string;
}

export async function importPembagianBatch(
  actor: UserProfile,
  rows: PembagianImportRow[],
  targetPeriodId: string,
  targetPeriodName: string,
  targetSchools: Sekolah[],
  targetPengawasList: Pengawas[],
  options: { overwriteExisting?: boolean } = {},
): Promise<{ assigned: number; skipped: string[] }> {
  const overwriteExisting = options.overwriteExisting ?? false;
  const skipped: string[] = [];
  let assigned = 0;

  const schoolByNpsn = new Map<string, Sekolah>();
  targetSchools.forEach((s) => schoolByNpsn.set(s.npsn.trim(), s));

  const pengawasByNip = new Map<string, Pengawas>();
  const pengawasByName = new Map<string, Pengawas>();
  targetPengawasList.forEach((p) => {
    const cleanNip = sanitizeId(p.nip || '');
    if (cleanNip) pengawasByNip.set(cleanNip, p);
    const cleanName = p.nama.trim().toLowerCase();
    if (cleanName) pengawasByName.set(cleanName, p);
  });

  const existingActiveSnap = await getDocs(
    query(periodCol(targetPeriodId, 'pembagian_sekolah'), where('status', '==', 'aktif'), limit(1000)),
  );
  const activeAssignmentBySchoolId = new Map<string, ReturnType<typeof doc>[]>();
  existingActiveSnap.forEach((d) => {
    const sId = String(d.data().sekolahId || '');
    if (!sId) return;
    const arr = activeAssignmentBySchoolId.get(sId) || [];
    arr.push(d.ref);
    activeAssignmentBySchoolId.set(sId, arr);
  });

  const seenNpsn = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);
  const workItems: {
    sekolah: Sekolah;
    pengawas: Pengawas;
    tanggalMulai: string;
    tanggalSelesai: string;
    keterangan: string;
  }[] = [];

  for (const row of rows) {
    const cleanNpsn = String(row.npsn || '').trim();
    if (!cleanNpsn) {
      skipped.push(`${row.namaSekolah || 'Baris tanpa NPSN'} (NPSN kosong)`);
      continue;
    }
    if (seenNpsn.has(cleanNpsn)) {
      skipped.push(`${cleanNpsn} (duplikat di berkas/sumber)`);
      continue;
    }
    seenNpsn.add(cleanNpsn);

    const sekolah = schoolByNpsn.get(cleanNpsn);
    if (!sekolah) {
      skipped.push(`${row.namaSekolah || cleanNpsn} (NPSN tidak ditemukan di periode aktif)`);
      continue;
    }

    const cleanNip = sanitizeId(row.nipPengawas || '');
    const cleanName = String(row.namaPengawas || '').trim().toLowerCase();
    const pengawas =
      (cleanNip ? pengawasByNip.get(cleanNip) : undefined) ||
      (cleanName ? pengawasByName.get(cleanName) : undefined);

    if (!pengawas) {
      skipped.push(`${sekolah.namaSekolah} (pengawas ${row.namaPengawas || row.nipPengawas || '-'} tidak ditemukan di periode aktif)`);
      continue;
    }

    if (sekolah.statusBinaan === 'Sudah Dibina' && !overwriteExisting) {
      skipped.push(`${sekolah.namaSekolah} (sudah memiliki pengawas binaan)`);
      continue;
    }

    workItems.push({
      sekolah,
      pengawas,
      tanggalMulai: (row.tanggalMulai || today).trim().slice(0, 20),
      tanggalSelesai: (row.tanggalSelesai || '').trim().slice(0, 20),
      keterangan: (row.keterangan || 'Ditetapkan melalui import/tarik data').trim().slice(0, 500),
    });
  }

  // Max 4 ops per item (archive old + new pembagian + update sekolah + riwayat) => chunk 80 = <= 320 ops (< 500)
  const chunkSize = 80;
  for (let i = 0; i < workItems.length; i += chunkSize) {
    const chunk = workItems.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const oldRefs = activeAssignmentBySchoolId.get(item.sekolah.id) || [];
      oldRefs.forEach((oldRef) => {
        batch.update(oldRef, {
          status: 'arsip',
          tanggalSelesai: item.tanggalMulai,
          updatedAt: serverTimestamp(),
        });
      });

      const newPembagianRef = doc(periodCol(targetPeriodId, 'pembagian_sekolah'));
      batch.set(newPembagianRef, {
        periodId: targetPeriodId,
        sekolahId: item.sekolah.id,
        npsn: item.sekolah.npsn,
        namaSekolah: item.sekolah.namaSekolah,
        kecamatan: item.sekolah.kecamatan,
        statusSekolah: item.sekolah.statusSekolah,
        pengawasId: item.pengawas.id,
        pengawasUid: item.pengawas.userId || '',
        pengawasNama: item.pengawas.nama,
        periode: targetPeriodName,
        tanggalMulai: item.tanggalMulai,
        tanggalSelesai: item.tanggalSelesai,
        status: 'aktif',
        keterangan: item.keterangan,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(periodDoc(targetPeriodId, 'sekolah', item.sekolah.id), {
        periodId: targetPeriodId,
        assignedPengawasId: item.pengawas.id,
        assignedPengawasUid: item.pengawas.userId || '',
        assignedPengawasNama: item.pengawas.nama,
        assignedPeriode: targetPeriodName,
        statusBinaan: 'Sudah Dibina',
        updatedAt: serverTimestamp(),
      });

      const riwayatRef = doc(periodCol(targetPeriodId, 'riwayat_pembagian'));
      batch.set(riwayatRef, {
        periodId: targetPeriodId,
        pembagianId: newPembagianRef.id,
        sekolahId: item.sekolah.id,
        namaSekolah: item.sekolah.namaSekolah,
        npsn: item.sekolah.npsn,
        periode: targetPeriodName,
        pengawasLamaId: item.sekolah.assignedPengawasId || '',
        pengawasLamaNama: item.sekolah.assignedPengawasNama || '-',
        pengawasLamaUid: item.sekolah.assignedPengawasUid || '',
        pengawasBaruId: item.pengawas.id,
        pengawasBaruNama: item.pengawas.nama,
        pengawasBaruUid: item.pengawas.userId || '',
        tanggalPerubahan: serverTimestamp(),
        alasanPerubahan: item.keterangan,
        userId: actor.uid,
        userNama: actor.fullName.slice(0, 120),
      });

      assigned++;
    }

    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(actor, 'Import Pembagian Binaan', 'pembagian_sekolah', targetPeriodId, null, {
        targetPeriodId,
        jumlahPenugasan: chunk.length,
        modeTimpa: overwriteExisting,
      }),
    );

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `periods/${targetPeriodId}/pembagian_sekolah`);
    }
  }

  return { assigned, skipped };
}

export async function pullPembagianFromPeriod(
  actor: UserProfile,
  sourcePeriodId: string,
  sourcePeriodName: string,
  targetPeriodId: string,
  targetPeriodName: string,
  options: { includeMissingMaster?: boolean; overwriteExisting?: boolean } = {},
): Promise<{
  assigned: number;
  addedSchools: number;
  addedPengawas: number;
  skipped: string[];
}> {
  if (sourcePeriodId === targetPeriodId) {
    throw new Error('Periode sumber tidak boleh sama dengan periode aktif.');
  }

  const includeMissingMaster = options.includeMissingMaster ?? true;
  let addedSchools = 0;
  let addedPengawas = 0;

  if (includeMissingMaster) {
    const [schoolRes, pengawasRes] = await Promise.all([
      pullSekolahFromPeriod(actor, sourcePeriodId, sourcePeriodName, targetPeriodId, {
        updateExisting: false,
      }),
      pullPengawasFromPeriod(actor, sourcePeriodId, sourcePeriodName, targetPeriodId, {
        updateExisting: false,
      }),
    ]);
    addedSchools = schoolRes.imported;
    addedPengawas = pengawasRes.imported;
  }

  const [sourceAssignments, sourcePengawas, targetSchools, targetPengawas] = await Promise.all([
    fetchPeriodAssignments(sourcePeriodId),
    fetchPeriodPengawas(sourcePeriodId),
    fetchPeriodSchools(targetPeriodId),
    fetchPeriodPengawas(targetPeriodId),
  ]);

  const sourcePengawasById = new Map<string, Pengawas>();
  sourcePengawas.forEach((p) => sourcePengawasById.set(p.id, p));

  const rows: PembagianImportRow[] = sourceAssignments.map((a) => {
    const sp = sourcePengawasById.get(a.pengawasId);
    return {
      npsn: a.npsn,
      namaSekolah: a.namaSekolah,
      nipPengawas: sp?.nip || '',
      namaPengawas: sp?.nama || a.pengawasNama,
      tanggalMulai: new Date().toISOString().slice(0, 10),
      tanggalSelesai: '',
      keterangan: `Ditarik dari pembagian periode ${sourcePeriodName}`,
    };
  });

  const result = await importPembagianBatch(
    actor,
    rows,
    targetPeriodId,
    targetPeriodName,
    targetSchools,
    targetPengawas,
    { overwriteExisting: options.overwriteExisting ?? false },
  );

  if (result.assigned > 0 || addedSchools > 0 || addedPengawas > 0) {
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(
        actor,
        'Tarik Pembagian Binaan dari Periode',
        'pembagian_sekolah',
        targetPeriodId,
        { sourcePeriodId, sourcePeriodName },
        {
          targetPeriodId,
          jumlahPenugasan: result.assigned,
          sekolahBaru: addedSchools,
          pengawasBaru: addedPengawas,
        },
      ),
    );
  }

  return {
    assigned: result.assigned,
    addedSchools,
    addedPengawas,
    skipped: result.skipped,
  };
}

export type { AuditLog, RiwayatPembagian };
