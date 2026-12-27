import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  extractFriendlyError,
  logOut,
  signInWithGoogle,
} from './lib/firebase';
import {
  bootstrapSuperAdmin,
  fetchActivePeriode,
  fetchCustomPeriodes,
  fetchUserProfile,
  isBootstrapAdminEmail,
  markAllNotificationsRead,
  markNotificationRead,
} from './lib/dataService';
import {
  DEFAULT_PERIODE,
  mergePeriodeOptions,
  type AuditLog,
  type NavMenuKey,
  type Notifikasi,
  type PembagianSekolah,
  type Pengawas,
  type Pengumuman,
  type Permohonan,
  type RiwayatPembagian,
  type Sekolah,
  type UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer, type ToastItem, type ToastType } from './components/Toast';
import { AuthScreen } from './components/AuthScreen';
import { DashboardLayout } from './components/DashboardLayout';
import { OverviewPage } from './components/OverviewPage';
import { SekolahPage } from './components/SekolahPage';
import { PengawasPage } from './components/PengawasPage';
import { PembagianPage } from './components/PembagianPage';
import { PetaPage } from './components/PetaPage';
import { LaporanPage } from './components/LaporanPage';
import { PengumumanPage } from './components/PengumumanPage';
import { PermohonanPage } from './components/PermohonanPage';
import { AuditLogPage } from './components/AuditLogPage';
import { ProfilPage } from './components/ProfilPage';
import { AccessLinkModal } from './components/AccessLinkModal';

function sortByCreatedDesc<T extends { createdAt?: { toMillis?: () => number } | null }>(arr: T[]): T[] {
  return [...arr].sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

function PortalApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);

  const [activeMenu, setActiveMenu] = useState<NavMenuKey>('ringkasan');
  const [activePeriode, setActivePeriode] = useState<string>(DEFAULT_PERIODE);
  const [customPeriodes, setCustomPeriodes] = useState<string[]>([]);

  // Domain state loaded securely from Firestore
  const [schools, setSchools] = useState<Sekolah[]>([]);
  const [pengawasList, setPengawasList] = useState<Pengawas[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [assignments, setAssignments] = useState<PembagianSekolah[]>([]);
  const [riwayat, setRiwayat] = useState<RiwayatPembagian[]>([]);
  const [pengumumanList, setPengumumanList] = useState<Pengumuman[]>([]);
  const [permohonanList, setPermohonanList] = useState<Permohonan[]>([]);
  const [notifications, setNotifications] = useState<Notifikasi[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [accessLinkOpen, setAccessLinkOpen] = useState(false);
  const [accessLinkTarget, setAccessLinkTarget] = useState<Pengawas | null>(null);

  const addToast = useCallback((type: ToastType, title: string, message?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, title, message }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Load workspace data based on verified role (bounded queries, no unfiltered scans)
  const loadWorkspaceData = useCallback(
    async (userProfile: UserProfile) => {
      if (userProfile.approvalStatus !== 'active') return;
      setDataLoading(true);
      const isAdmin = userProfile.role === 'super_admin';

      try {
        const [periodeVal, customList] = await Promise.all([
          fetchActivePeriode(),
          fetchCustomPeriodes(),
        ]);
        setActivePeriode(periodeVal);
        setCustomPeriodes(customList);

        if (isAdmin) {
          const [
            sekolahSnap,
            pengawasSnap,
            usersSnap,
            pembagianSnap,
            riwayatSnap,
            pengumumanSnap,
            permohonanSnap,
            notifOwnSnap,
            notifAdminSnap,
            auditSnap,
          ] = await Promise.all([
            getDocs(query(collection(db, 'sekolah'), limit(500))),
            getDocs(query(collection(db, 'pengawas'), limit(300))),
            getDocs(query(collection(db, 'users'), limit(300))),
            getDocs(query(collection(db, 'pembagian_sekolah'), limit(500))),
            getDocs(query(collection(db, 'riwayat_pembagian'), limit(300))),
            getDocs(query(collection(db, 'pengumuman'), limit(100))),
            getDocs(query(collection(db, 'permohonan'), limit(200))),
            getDocs(query(collection(db, 'notifikasi'), where('userId', '==', userProfile.uid), limit(50))),
            getDocs(query(collection(db, 'notifikasi'), where('userId', '==', 'ADMIN'), limit(50))),
            getDocs(query(collection(db, 'audit_log'), limit(300))),
          ]);

          setSchools(
            sekolahSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Sekolah, 'id'>) }))
              .sort((a, b) => a.namaSekolah.localeCompare(b.namaSekolah)),
          );
          setPengawasList(
            pengawasSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Pengawas, 'id'>) }))
              .sort((a, b) => a.nama.localeCompare(b.nama)),
          );
          setUsersList(
            sortByCreatedDesc(
              usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) })),
            ),
          );
          setAssignments(
            sortByCreatedDesc(
              pembagianSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PembagianSekolah, 'id'>) })),
            ),
          );
          setRiwayat(
            riwayatSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<RiwayatPembagian, 'id'>) }))
              .sort(
                (a, b) =>
                  (b.tanggalPerubahan?.toMillis?.() || 0) -
                  (a.tanggalPerubahan?.toMillis?.() || 0),
              ),
          );
          setPengumumanList(
            sortByCreatedDesc(
              pengumumanSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Pengumuman, 'id'>) })),
            ),
          );
          setPermohonanList(
            sortByCreatedDesc(
              permohonanSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Permohonan, 'id'>) })),
            ),
          );
          const mergedNotifs = new Map<string, Notifikasi>();
          [...notifOwnSnap.docs, ...notifAdminSnap.docs].forEach((d) => {
            mergedNotifs.set(d.id, { id: d.id, ...(d.data() as Omit<Notifikasi, 'id'>) });
          });
          setNotifications(sortByCreatedDesc(Array.from(mergedNotifs.values())));
          setAuditLogs(
            sortByCreatedDesc(
              auditSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) })),
            ),
          );
        } else {
          // Active Pengawas: full dashboard read-only data (users & audit_log stay Admin-only)
          const uid = userProfile.uid;
          const [
            sekolahSnap,
            pengawasSnap,
            pembagianSnap,
            riwayatSnap,
            pengumumanSnap,
            permohonanSnap,
            notifSnap,
          ] = await Promise.all([
            getDocs(query(collection(db, 'sekolah'), limit(500))),
            getDocs(query(collection(db, 'pengawas'), limit(300))),
            getDocs(query(collection(db, 'pembagian_sekolah'), limit(500))),
            getDocs(query(collection(db, 'riwayat_pembagian'), limit(300))),
            getDocs(query(collection(db, 'pengumuman'), where('status', '==', 'dipublikasikan'), limit(100))),
            getDocs(query(collection(db, 'permohonan'), where('userId', '==', uid), limit(100))),
            getDocs(query(collection(db, 'notifikasi'), where('userId', '==', uid), limit(50))),
          ]);

          setSchools(
            sekolahSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Sekolah, 'id'>) }))
              .sort((a, b) => a.namaSekolah.localeCompare(b.namaSekolah)),
          );
          setPengawasList(
            pengawasSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Pengawas, 'id'>) }))
              .sort((a, b) => a.nama.localeCompare(b.nama)),
          );
          setUsersList([]);
          setAssignments(
            sortByCreatedDesc(
              pembagianSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PembagianSekolah, 'id'>) })),
            ),
          );
          setRiwayat(
            riwayatSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<RiwayatPembagian, 'id'>) }))
              .sort(
                (a, b) =>
                  (b.tanggalPerubahan?.toMillis?.() || 0) -
                  (a.tanggalPerubahan?.toMillis?.() || 0),
              ),
          );
          setPengumumanList(
            sortByCreatedDesc(
              pengumumanSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Pengumuman, 'id'>) })),
            ),
          );
          setPermohonanList(
            sortByCreatedDesc(
              permohonanSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Permohonan, 'id'>) })),
            ),
          );
          setNotifications(
            sortByCreatedDesc(
              notifSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Notifikasi, 'id'>) })),
            ),
          );
          setAuditLogs([]);
        }
      } catch (err) {
        addToast('error', 'Gagal Memuat Data', extractFriendlyError(err));
      } finally {
        setDataLoading(false);
      }
    },
    [addToast],
  );

  // Auth readiness listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setSchools([]);
        setPengawasList([]);
        setUsersList([]);
        setAssignments([]);
        setRiwayat([]);
        setPengumumanList([]);
        setPermohonanList([]);
        setNotifications([]);
        setAuditLogs([]);
        setAuthLoading(false);
        return;
      }

      try {
        let userProfile = await fetchUserProfile(user.uid);
        // Safe server-verified bootstrap for Super Admin email
        if (!userProfile && user.emailVerified && isBootstrapAdminEmail(user.email)) {
          userProfile = await bootstrapSuperAdmin(
            user.uid,
            user.email || '',
            user.displayName || 'Administrator Utama',
            user.photoURL || '',
          );
        }
        setProfile(userProfile);
        if (userProfile && userProfile.approvalStatus === 'active') {
          await loadWorkspaceData(userProfile);
        }
      } catch (err) {
        addToast('error', 'Gagal Memverifikasi Profil', extractFriendlyError(err));
      } finally {
        setAuthLoading(false);
      }
    });
    return unsubscribe;
  }, [addToast, loadWorkspaceData]);

  const handleRefresh = useCallback(async () => {
    if (!firebaseUser) return;
    const fresh = await fetchUserProfile(firebaseUser.uid);
    if (fresh) {
      setProfile(fresh);
      if (fresh.approvalStatus === 'active') {
        await loadWorkspaceData(fresh);
      }
    }
  }, [firebaseUser, loadWorkspaceData]);

  const handleLogout = async () => {
    await logOut();
    setActiveMenu('ringkasan');
  };

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, statusBaca: true } : n)),
      );
    } catch (err) {
      addToast('error', 'Gagal Memperbarui Notifikasi', extractFriendlyError(err));
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead(notifications);
      setNotifications((prev) => prev.map((n) => ({ ...n, statusBaca: true })));
    } catch (err) {
      addToast('error', 'Gagal Memperbarui Notifikasi', extractFriendlyError(err));
    }
  };

  const isAuthenticatedActive = Boolean(firebaseUser && profile && profile.approvalStatus === 'active');

  if (!isAuthenticatedActive) {
    return (
      <>
        <AuthScreen
          firebaseUser={firebaseUser}
          profile={profile}
          authLoading={authLoading}
          onGoogleLogin={async () => {
            await signInWithGoogle();
          }}
          onLogout={handleLogout}
          onProfileUpdated={(updated) => setProfile(updated)}
          onToast={addToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const activeProfile = profile as UserProfile;
  const isAdmin = activeProfile.role === 'super_admin';
  const pendingCount = usersList.filter(
    (u) => u.role === 'pengawas' && u.approvalStatus === 'pending',
  ).length;
  const pendingRequestsCount = permohonanList.filter((r) => r.status === 'menunggu').length;

  return (
    <>
      <DashboardLayout
        profile={activeProfile}
        activeMenu={activeMenu}
        onSelectMenu={setActiveMenu}
        activePeriode={activePeriode}
        pendingCount={pendingCount}
        pendingRequestsCount={pendingRequestsCount}
        notifications={notifications}
        onMarkRead={handleMarkRead}
        onMarkAllRead={handleMarkAllRead}
        onOpenAccessLink={
          isAdmin
            ? () => {
                setAccessLinkTarget(null);
                setAccessLinkOpen(true);
              }
            : undefined
        }
        onLogout={handleLogout}
      >
        {dataLoading ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-32 bg-slate-200/70 rounded-xl" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="h-24 bg-slate-200/70 rounded-xl" />
              <div className="h-24 bg-slate-200/70 rounded-xl" />
              <div className="h-24 bg-slate-200/70 rounded-xl" />
              <div className="h-24 bg-slate-200/70 rounded-xl" />
            </div>
            <div className="h-64 bg-slate-200/70 rounded-xl" />
          </div>
        ) : (
          <>
            {activeMenu === 'ringkasan' && (
              <OverviewPage
                profile={activeProfile}
                schools={schools}
                pengawasList={pengawasList}
                usersList={usersList}
                pengumumanList={pengumumanList}
                activePeriode={activePeriode}
                onNavigate={setActiveMenu}
              />
            )}
            {activeMenu === 'sekolah' && (
              <SekolahPage
                profile={activeProfile}
                schools={schools}
                onRefresh={handleRefresh}
                onToast={addToast}
              />
            )}
            {activeMenu === 'pengawas' && (
              <PengawasPage
                profile={activeProfile}
                pengawasList={pengawasList}
                usersList={usersList}
                schools={schools}
                onOpenAccessLink={(target) => {
                  setAccessLinkTarget(target || null);
                  setAccessLinkOpen(true);
                }}
                onRefresh={handleRefresh}
                onToast={addToast}
              />
            )}
            {activeMenu === 'pembagian' && (
              <PembagianPage
                profile={activeProfile}
                schools={schools}
                pengawasList={pengawasList}
                assignments={assignments}
                riwayat={riwayat}
                activePeriode={activePeriode}
                periodeOptions={mergePeriodeOptions(customPeriodes, activePeriode)}
                onRefresh={handleRefresh}
                onToast={addToast}
              />
            )}
            {activeMenu === 'peta' && (
              <PetaPage
                profile={activeProfile}
                schools={schools}
                pengawasList={pengawasList}
              />
            )}
            {activeMenu === 'laporan' && (
              <LaporanPage
                profile={activeProfile}
                schools={schools}
                pengawasList={pengawasList}
                assignments={assignments}
                riwayat={riwayat}
                activePeriode={activePeriode}
              />
            )}
            {activeMenu === 'pengumuman' && (
              <PengumumanPage
                profile={activeProfile}
                items={pengumumanList}
                pengawasList={pengawasList}
                onRefresh={handleRefresh}
                onToast={addToast}
              />
            )}
            {activeMenu === 'permohonan' && (
              <PermohonanPage
                profile={activeProfile}
                items={permohonanList}
                schools={schools}
                onRefresh={handleRefresh}
                onToast={addToast}
              />
            )}
            {activeMenu === 'audit' && isAdmin && (
              <AuditLogPage logs={auditLogs} />
            )}
            {activeMenu === 'profil' && (
              <ProfilPage
                profile={activeProfile}
                activePeriode={activePeriode}
                customPeriodes={customPeriodes}
                onProfileUpdated={handleRefresh}
                onPeriodeUpdated={setActivePeriode}
                onCustomPeriodesUpdated={setCustomPeriodes}
                onToast={addToast}
              />
            )}
          </>
        )}
      </DashboardLayout>
      <AccessLinkModal
        open={accessLinkOpen}
        profile={activeProfile}
        targetPengawas={accessLinkTarget}
        onClose={() => setAccessLinkOpen(false)}
        onToast={addToast}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalApp />
    </ErrorBoundary>
  );
}
