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
  SUPER_ADMIN_EMAILS,
  sanitizeId,
  type AnnouncementStatus,
  type ApprovalStatus,
  type AuditLog,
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
  type UserProfile,
} from '../types';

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
// User Profile & Bootstrap Admin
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

  // Check zero-PII NIP uniqueness registry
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

    // Notify admin channel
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

    // Record audit entry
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
// Admin Approval Workflow
// ------------------------------------------------------------------
export async function approveUserAccount(
  actor: UserProfile,
  targetUser: UserProfile,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', targetUser.uid);
    batch.update(userRef, {
      approvalStatus: 'active',
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    });

    // Check if pengawas record already exists linked to this userId or NIP
    const pengawasRef = doc(db, 'pengawas', targetUser.uid);
    const existingPengawas = await getDoc(pengawasRef);
    if (existingPengawas.exists()) {
      batch.update(pengawasRef, {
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
        { approvalStatus: 'active', nama: targetUser.fullName, nip: targetUser.nip },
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
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'pengawas', pengawas.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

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
        { status: pengawas.status, nama: pengawas.nama },
        { status: nextStatus, nama: pengawas.nama },
      ),
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pengawas/${pengawas.id}`);
  }
}

// ------------------------------------------------------------------
// CRUD Sekolah (NPSN as Document ID for structural uniqueness)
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

export async function createSekolah(actor: UserProfile, input: SekolahInput): Promise<void> {
  const cleanNpsn = input.npsn.trim();
  if (!NPSN_REGEX.test(cleanNpsn)) {
    throw new Error('NPSN harus berupa 8–10 digit angka.');
  }

  const ref = doc(db, 'sekolah', cleanNpsn);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error(`Sekolah dengan NPSN ${cleanNpsn} sudah terdaftar (${existing.data().namaSekolah}).`);
    }

    const coords = normalizeCoords(input.latitude, input.longitude);
    const payload = {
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
        npsn: cleanNpsn,
        namaSekolah: payload.namaSekolah,
        kecamatan: payload.kecamatan,
      }),
    );
    await batch.commit();
  } catch (err) {
    if (err instanceof Error && err.message.includes('sudah terdaftar')) throw err;
    handleFirestoreError(err, OperationType.CREATE, `sekolah/${cleanNpsn}`);
  }
}

export async function updateSekolah(
  actor: UserProfile,
  existing: Sekolah,
  input: SekolahInput,
): Promise<void> {
  const coords = normalizeCoords(input.latitude, input.longitude);
  try {
    const batch = writeBatch(db);
    const ref = doc(db, 'sekolah', existing.id);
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
        { namaSekolah: existing.namaSekolah, kecamatan: existing.kecamatan, statusSekolah: existing.statusSekolah },
        { namaSekolah: nextData.namaSekolah, kecamatan: nextData.kecamatan, statusSekolah: nextData.statusSekolah },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sekolah/${existing.id}`);
  }
}

export async function deleteSekolah(actor: UserProfile, sekolah: Sekolah): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'sekolah', sekolah.id));
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Hapus Data Sekolah',
        'sekolah',
        sekolah.id,
        { npsn: sekolah.npsn, namaSekolah: sekolah.namaSekolah, kecamatan: sekolah.kecamatan },
        null,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `sekolah/${sekolah.id}`);
  }
}

export async function importSekolahBatch(
  actor: UserProfile,
  rows: SekolahInput[],
): Promise<{ imported: number; skipped: string[] }> {
  const skipped: string[] = [];
  let imported = 0;

  // Firestore batch limit is 500 ops; chunk by 150 rows (safe margin with audit doc)
  const chunkSize = 150;
  const existingIds = new Set<string>();
  const existingSnap = await getDocs(query(collection(db, 'sekolah'), limit(1000)));
  existingSnap.forEach((d) => existingIds.add(d.id));

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    let ops = 0;

    for (const row of chunk) {
      const cleanNpsn = String(row.npsn || '').trim();
      if (!NPSN_REGEX.test(cleanNpsn)) {
        skipped.push(`${row.namaSekolah || 'Baris tanpa nama'} (NPSN tidak valid: ${cleanNpsn})`);
        continue;
      }
      if (existingIds.has(cleanNpsn)) {
        skipped.push(`${row.namaSekolah} (NPSN ${cleanNpsn} duplikat)`);
        continue;
      }
      existingIds.add(cleanNpsn);
      const coords = normalizeCoords(row.latitude, row.longitude);
      batch.set(doc(db, 'sekolah', cleanNpsn), {
        npsn: cleanNpsn,
        namaSekolah: String(row.namaSekolah || '').trim().slice(0, 160),
        statusSekolah: row.statusSekolah === 'Swasta' ? 'Swasta' : 'Negeri',
        alamat: String(row.alamat || '').trim().slice(0, 300),
        desa: String(row.desa || '').trim().slice(0, 100),
        kecamatan: String(row.kecamatan || '').trim().slice(0, 80),
        namaKepalaSekolah: String(row.namaKepalaSekolah || '').trim().slice(0, 120),
        nomorHp: String(row.nomorHp || '').trim().slice(0, 30),
        email: String(row.email || '').trim().slice(0, 150),
        jumlahSiswa: Math.max(0, Math.round(Number(row.jumlahSiswa) || 0)),
        ...coords,
        assignedPengawasId: '',
        assignedPengawasUid: '',
        assignedPengawasNama: '',
        assignedPeriode: '',
        statusBinaan: 'Belum Dibina',
        keterangan: String(row.keterangan || '').trim().slice(0, 500),
        status: 'aktif',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      ops++;
      imported++;
    }

    if (ops > 0) {
      batch.set(
        doc(collection(db, 'audit_log')),
        buildAuditDoc(actor, 'Import Excel Data Sekolah', 'sekolah', 'batch', null, {
          jumlahDiimport: ops,
        }),
      );
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'sekolah');
      }
    }
  }

  return { imported, skipped };
}

// ------------------------------------------------------------------
// CRUD Pengawas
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

export async function createPengawas(actor: UserProfile, input: PengawasInput): Promise<void> {
  const cleanNip = sanitizeId(input.nip);
  if (!cleanNip) throw new Error('NIP wajib diisi.');
  try {
    const ref = doc(collection(db, 'pengawas'));
    const batch = writeBatch(db);
    const data = {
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
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(actor, 'Tambah Data Pengawas', 'pengawas', ref.id, null, {
        nip: data.nip,
        nama: data.nama,
      }),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'pengawas');
  }
}

export async function updatePengawas(
  actor: UserProfile,
  existing: Pengawas,
  input: PengawasInput,
): Promise<void> {
  const cleanNip = sanitizeId(input.nip);
  if (!cleanNip) throw new Error('NIP wajib diisi.');
  try {
    const batch = writeBatch(db);
    const ref = doc(db, 'pengawas', existing.id);
    const nextData = {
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
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Ubah Data Pengawas',
        'pengawas',
        existing.id,
        { nip: existing.nip, nama: existing.nama, status: existing.status },
        { nip: nextData.nip, nama: nextData.nama, status: nextData.status },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pengawas/${existing.id}`);
  }
}

export async function deletePengawas(actor: UserProfile, pengawas: Pengawas): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'pengawas', pengawas.id));
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(
        actor,
        'Hapus Data Pengawas',
        'pengawas',
        pengawas.id,
        { nip: pengawas.nip, nama: pengawas.nama },
        null,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pengawas/${pengawas.id}`);
  }
}

export async function importPengawasBatch(
  actor: UserProfile,
  rows: PengawasInput[],
): Promise<{ imported: number; skipped: string[] }> {
  const skipped: string[] = [];
  let imported = 0;

  const existingSnap = await getDocs(query(collection(db, 'pengawas'), limit(500)));
  const existingNips = new Set<string>();
  existingSnap.forEach((d) => {
    const nip = sanitizeId(String(d.data().nip || ''));
    if (nip) existingNips.add(nip);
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
    const ref = doc(collection(db, 'pengawas'));
    batch.set(ref, {
      userId: '',
      nip: cleanNip.slice(0, 30),
      nama: String(row.nama || '').trim().slice(0, 120),
      pangkat: String(row.pangkat || '').trim().slice(0, 80),
      jabatan: String(row.jabatan || 'Pengawas Sekolah Ahli Madya').trim().slice(0, 100),
      jenjang: String(row.jenjang || 'SMP').trim().slice(0, 40),
      email: String(row.email || '').trim().slice(0, 150),
      nomorHp: String(row.nomorHp || '').trim().slice(0, 30),
      kecamatanTugas: String(row.kecamatanTugas || '').trim().slice(0, 80),
      status: 'active',
      keterangan: String(row.keterangan || '').trim().slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    imported++;
  }

  if (imported > 0) {
    batch.set(
      doc(collection(db, 'audit_log')),
      buildAuditDoc(actor, 'Import Excel Data Pengawas', 'pengawas', 'batch', null, {
        jumlahDiimport: imported,
      }),
    );
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'pengawas');
    }
  }
  return { imported, skipped };
}

// ------------------------------------------------------------------
// Pembagian Sekolah Binaan (Atomic Transaction - Prevents Double Assignment)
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
): Promise<void> {
  const schoolRef = doc(db, 'sekolah', sekolah.id);
  const newPembagianRef = doc(collection(db, 'pembagian_sekolah'));
  const riwayatRef = doc(collection(db, 'riwayat_pembagian'));
  const auditRef = doc(collection(db, 'audit_log'));

  // Query active assignments for this school & period outside transaction
  const activeSnap = await getDocs(
    query(
      collection(db, 'pembagian_sekolah'),
      where('sekolahId', '==', sekolah.id),
      where('periode', '==', options.periode),
      where('status', '==', 'aktif'),
      limit(10),
    ),
  );

  try {
    await runTransaction(db, async (tx) => {
      const freshSchool = await tx.get(schoolRef);
      if (!freshSchool.exists()) {
        throw new Error('Data sekolah tidak ditemukan.');
      }
      const oldData = freshSchool.data() as Omit<Sekolah, 'id'>;
      const oldPengawasId = oldData.assignedPengawasId || '';
      const oldPengawasNama = oldData.assignedPengawasNama || '';
      const oldPengawasUid = oldData.assignedPengawasUid || '';

      // Archive previous active assignments for same school & period (never delete)
      for (const activeDoc of activeSnap.docs) {
        tx.update(activeDoc.ref, {
          status: 'arsip',
          tanggalSelesai: options.tanggalMulai,
          updatedAt: serverTimestamp(),
        });
      }

      // Create new active assignment
      tx.set(newPembagianRef, {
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

      // Update denormalized assignment on school document
      tx.update(schoolRef, {
        assignedPengawasId: newPengawas.id,
        assignedPengawasUid: newPengawas.userId || '',
        assignedPengawasNama: newPengawas.nama,
        assignedPeriode: options.periode,
        statusBinaan: 'Sudah Dibina',
        updatedAt: serverTimestamp(),
      });

      // Record immutable history entry
      tx.set(riwayatRef, {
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
        alasanPerubahan: (options.alasanPerubahan || options.keterangan || (oldPengawasId ? 'Pemindahan pengawas binaan' : 'Penetapan awal pengawas binaan')).slice(0, 500),
        userId: actor.uid,
        userNama: actor.fullName.slice(0, 120),
      });

      // Audit log
      tx.set(
        auditRef,
        buildAuditDoc(
          actor,
          oldPengawasId ? 'Pemindahan Sekolah Binaan' : 'Pembagian Sekolah Binaan',
          'pembagian_sekolah',
          newPembagianRef.id,
          { sekolah: sekolah.namaSekolah, pengawas: oldPengawasNama || 'Belum ada', periode: options.periode },
          { sekolah: sekolah.namaSekolah, pengawas: newPengawas.nama, periode: options.periode },
        ),
      );
    });

    // Notify new supervisor & old supervisor (outside transaction to keep transaction minimal)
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
    handleFirestoreError(err, OperationType.WRITE, `pembagian_sekolah/${sekolah.id}`);
  }
}

export async function assignMultipleSchools(
  actor: UserProfile,
  opts: AssignSchoolOptions,
): Promise<number> {
  let count = 0;
  for (const sekolah of opts.schools) {
    await assignSingleSchoolAtomic(actor, sekolah, opts.pengawas, {
      periode: opts.periode,
      tanggalMulai: opts.tanggalMulai,
      tanggalSelesai: opts.tanggalSelesai,
      keterangan: opts.keterangan,
    });
    count++;
  }
  return count;
}

export async function unassignSchoolAtomic(
  actor: UserProfile,
  sekolah: Sekolah,
  periode: string,
  alasan: string,
): Promise<void> {
  const activeSnap = await getDocs(
    query(
      collection(db, 'pembagian_sekolah'),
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

    batch.update(doc(db, 'sekolah', sekolah.id), {
      assignedPengawasId: '',
      assignedPengawasUid: '',
      assignedPengawasNama: '',
      assignedPeriode: '',
      statusBinaan: 'Belum Dibina',
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(collection(db, 'riwayat_pembagian')), {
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
          `Penugasan ${sekolah.namaSekolah} telah diarsipkan oleh Administrator. Alasan: ${alasan || '-'}`,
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
        { sekolah: sekolah.namaSekolah, pengawas: sekolah.assignedPengawasNama },
        { sekolah: sekolah.namaSekolah, pengawas: 'Belum Dibina', alasan },
      ),
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `pembagian_sekolah/${sekolah.id}`);
  }
}

// ------------------------------------------------------------------
// Pengumuman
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
): Promise<void> {
  const cleanLinks = normalizePengumumanLinks(input.tautan);
  try {
    const batch = writeBatch(db);
    const ref = input.id
      ? doc(db, 'pengumuman', input.id)
      : doc(collection(db, 'pengumuman'));

    if (input.id) {
      batch.update(ref, {
        judul: input.judul.trim().slice(0, 160),
        isi: input.isi.trim().slice(0, 4000),
        tanggalPublikasi: input.tanggalPublikasi,
        status: input.status,
        tautan: cleanLinks,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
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

    // Notify linked active pengawas on new published announcement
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
        { judul: input.judul.trim(), status: input.status, jumlahTautan: cleanLinks.length },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'pengumuman');
  }
}

export async function deletePengumuman(actor: UserProfile, item: Pengumuman): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pengumuman', item.id));
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(actor, 'Hapus Pengumuman', 'pengumuman', item.id, { judul: item.judul }, null),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pengumuman/${item.id}`);
  }
}

// ------------------------------------------------------------------
// Permohonan Pengawas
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
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const ref = doc(collection(db, 'permohonan'));
    batch.set(ref, {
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
    handleFirestoreError(err, OperationType.CREATE, 'permohonan');
  }
}

export async function respondPermohonan(
  actor: UserProfile,
  item: Permohonan,
  status: RequestStatus,
  tanggapan: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'permohonan', item.id), {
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
        { status: item.status, judul: item.judul },
        { status, tanggapanAdmin: tanggapan.trim() },
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `permohonan/${item.id}`);
  }
}

// ------------------------------------------------------------------
// Notifikasi & Settings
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
  try {
    const snap = await getDoc(doc(db, 'settings', 'periode_aktif'));
    if (!snap.exists()) return DEFAULT_PERIODE;
    return String(snap.data().value || DEFAULT_PERIODE);
  } catch {
    return DEFAULT_PERIODE;
  }
}

export async function saveActivePeriode(actor: UserProfile, periode: string): Promise<void> {
  const cleanPeriode = periode.trim().slice(0, 40);
  if (!cleanPeriode) {
    throw new Error('Nama periode tidak boleh kosong.');
  }
  try {
    await setDoc(doc(db, 'settings', 'periode_aktif'), {
      key: 'periode_aktif',
      value: cleanPeriode,
      label: 'Periode Tahun Pengawasan Aktif',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(
        actor,
        'Ubah Periode Pengawasan Aktif',
        'settings',
        'periode_aktif',
        null,
        { periode: cleanPeriode },
      ),
    );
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
    throw new Error('Daftar periode tambahan sudah mencapai batas maksimal. Hapus periode lama yang tidak digunakan.');
  }
  try {
    await setDoc(doc(db, 'settings', 'periode_list'), {
      key: 'periode_list',
      value: encoded,
      label: 'Daftar Periode Pengawasan Tambahan',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await addDoc(
      collection(db, 'audit_log'),
      buildAuditDoc(
        actor,
        'Perbarui Daftar Periode Pengawasan',
        'settings',
        'periode_list',
        null,
        { count: unique.length },
      ),
    );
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

// Type exports for convenience
export type { AuditLog, RiwayatPembagian };
