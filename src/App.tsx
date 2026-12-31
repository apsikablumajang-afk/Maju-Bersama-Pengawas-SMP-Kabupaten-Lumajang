import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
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
  bootstrapPeriodsIfNeeded,
  bootstrapSuperAdmin,
  detectLegacyMigrationStatus,
  fetchActivePeriodState,
  fetchPeriods,
  fetchUserProfile,
  isBootstrapAdminEmail,
  linkPengawasRecordsToUid,
  markAllNotificationsRead,
  markNotificationRead,
  periodCol,
  syncMissingAuthorizedEmails,
  tryAutoActivatePreauthorizedUser,
} from './lib/dataService';
import {
  DEFAULT_PERIODE,
  toPeriodId,
  type AuditLog,
  type LegacyMigrationSummary,
  type NavMenuKey,
  type Notifikasi,
  type PembagianSekolah,
  type Pengawas,
  type Pengumuman,
  type Permohonan,
  type RiwayatPembagian,
  type Sekolah,
  type SupervisionPeriod,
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
  const [periods, setPeriods] = useState<SupervisionPeriod[]>([]);
  const [activePeriodId, setActivePeriodId] = useState<string>(() => toPeriodId(DEFAULT_PERIODE));
  const [activePeriode, setActivePeriode] = useState<string>(DEFAULT_PERIODE);
  const [legacyStatus, setLegacyStatus] = useState<LegacyMigrationSummary | null>(null);

  const activePeriodIdRef = useRef<string>(toPeriodId(DEFAULT_PERIODE));
  const profileRef = useRef<UserProfile | null>(null);
  useEffect(() => {
    activePeriodIdRef.current = activePeriodId;
  }, [activePeriodId]);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  // Period-isolated operational data (switches synchronously when activePeriodId changes)
  const [schools, setSchools] = useState<Sekolah[]>([]);
  const [pengawasList, setPengawasList] = useState<Pengawas[]>([]);
  const [assignments, setAssignments] = useState<PembagianSekolah[]>([]);
  const [riwayat, setRiwayat] = useState<RiwayatPembagian[]>([]);
  const [pengumumanList, setPengumumanList] = useState<Pengumuman[]>([]);
  const [permohonanList, setPermohonanList] = useState<Permohonan[]>([]);

  // Global account/system data (never changes when switching period)
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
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

  const loadPeriodOperationalData = useCallback(
    async (userProfile: UserProfile, targetPeriodId: string) => {
      const isAdmin = userProfile.role === 'super_admin';
      const uid = userProfile.uid;

      const [
        sekolahSnap,
        pengawasSnap,
        pembagianSnap,
        riwayatSnap,
        pengumumanSnap,
        permohonanSnap,
      ] = await Promise.all([
        getDocs(query(periodCol(targetPeriodId, 'sekolah'), limit(500))),
        getDocs(query(periodCol(targetPeriodId, 'pengawas'), limit(300))),
        getDocs(query(periodCol(targetPeriodId, 'pembagian_sekolah'), limit(500))),
        getDocs(query(periodCol(targetPeriodId, 'riwayat_pembagian'), limit(300))),
        isAdmin
          ? getDocs(query(periodCol(targetPeriodId, 'pengumuman'), limit(100)))
          : getDocs(
              query(
                periodCol(targetPeriodId, 'pengumuman'),
                where('status', '==', 'dipublikasikan'),
                limit(100),
              ),
            ),
        isAdmin
          ? getDocs(query(periodCol(targetPeriodId, 'permohonan'), limit(200)))
          : getDocs(
              query(
                periodCol(targetPeriodId, 'permohonan'),
                where('userId', '==', uid),
                limit(100),
              ),
            ),
      ]);

      setSchools(
        sekolahSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Sekolah, 'id'>) }))
          .sort((a, b) => a.namaSekolah.localeCompare(b.namaSekolah)),
      );
      const parsedPengawas = pengawasSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Pengawas, 'id'>) }))
        .sort((a, b) => a.nama.localeCompare(b.nama));
      setPengawasList(parsedPengawas);
      if (isAdmin && parsedPengawas.length > 0) {
        // Ensure existing supervisors entered directly in Data Pengawas can log in immediately.
        syncMissingAuthorizedEmails(userProfile, targetPeriodId, parsedPengawas).catch(() => {
          // Non-fatal background sync
        });
      }
      setAssignments(
        sortByCreatedDesc(
          pembagianSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PembagianSekolah, 'id'>),
          })),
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
          pengumumanSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Pengumuman, 'id'>),
          })),
        ),
      );
      setPermohonanList(
        sortByCreatedDesc(
          permohonanSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Permohonan, 'id'>),
          })),
        ),
      );
    },
    [],
  );

  // Load workspace data based on verified role (global + active period operational subcollections)
  const loadWorkspaceData = useCallback(
    async (userProfile: UserProfile) => {
      if (userProfile.approvalStatus !== 'active') return;
      setDataLoading(true);
      const isAdmin = userProfile.role === 'super_admin';

      try {
        let resolvedPeriodId = activePeriodIdRef.current;
        let resolvedPeriodName = activePeriode;

        if (isAdmin) {
          const [periodBoot, migrationSummary] = await Promise.all([
            bootstrapPeriodsIfNeeded(userProfile),
            detectLegacyMigrationStatus(),
          ]);
          setPeriods(periodBoot.periods);
          setActivePeriodId(periodBoot.activePeriodId);
          setActivePeriode(periodBoot.activePeriodName);
          activePeriodIdRef.current = periodBoot.activePeriodId;
          resolvedPeriodId = periodBoot.activePeriodId;
          resolvedPeriodName = periodBoot.activePeriodName;
          setLegacyStatus(migrationSummary);

          const [usersSnap, notifOwnSnap, notifAdminSnap, auditSnap] = await Promise.all([
            getDocs(query(collection(db, 'users'), limit(300))),
            getDocs(query(collection(db, 'notifikasi'), where('userId', '==', userProfile.uid), limit(50))),
            getDocs(query(collection(db, 'notifikasi'), where('userId', '==', 'ADMIN'), limit(50))),
            getDocs(query(collection(db, 'audit_log'), limit(300))),
          ]);

          setUsersList(
            sortByCreatedDesc(
              usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) })),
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
          // Active Pengawas: resolve global active period & read global notifications only
          const [activeState, periodList, notifSnap] = await Promise.all([
            fetchActivePeriodState(),
            fetchPeriods(),
            getDocs(query(collection(db, 'notifikasi'), where('userId', '==', userProfile.uid), limit(50))),
          ]);
          const matchedPeriod = periodList.find((p) => p.periodId === activeState.activePeriodId);
          resolvedPeriodId = activeState.activePeriodId;
          resolvedPeriodName = matchedPeriod?.periodName || activeState.activePeriodName;

          setPeriods(periodList);
          setActivePeriodId(resolvedPeriodId);
          setActivePeriode(resolvedPeriodName);
          activePeriodIdRef.current = resolvedPeriodId;
          setLegacyStatus(null);
          setUsersList([]);
          setNotifications(
            sortByCreatedDesc(
              notifSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Notifikasi, 'id'>) })),
            ),
          );
          setAuditLogs([]);
        }

        if (!isAdmin) {
          try {
            await linkPengawasRecordsToUid(userProfile, resolvedPeriodId);
          } catch {
            // Non-fatal if already linked or no matching supervisor record
          }
        }

        await loadPeriodOperationalData(userProfile, resolvedPeriodId);
      } catch (err) {
        addToast('error', 'Gagal Memuat Data', extractFriendlyError(err));
      } finally {
        setDataLoading(false);
      }
    },
    [activePeriode, addToast, loadPeriodOperationalData],
  );

  // Auth readiness listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setPeriods([]);
        setLegacyStatus(null);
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
        } else if (
          user.emailVerified &&
          (!userProfile ||
            (userProfile.role === 'pengawas' && userProfile.approvalStatus === 'pending'))
        ) {
          const activated = await tryAutoActivatePreauthorizedUser(
            user.uid,
            user.email || '',
            user.displayName || '',
            user.photoURL || '',
            userProfile,
          );
          if (activated?.autoActivated) {
            userProfile = activated.profile;
            addToast(
              'success',
              'Akses Langsung Aktif',
              'Email Anda telah terdaftar di Data Pengawas oleh Super Admin.',
            );
          }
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

  // Real-time global sync when active period changes across users/devices
  const isAuthenticatedActive = Boolean(firebaseUser && profile && profile.approvalStatus === 'active');
  const activeUid = profile?.uid || '';
  const activeRole = profile?.role || '';

  useEffect(() => {
    if (!isAuthenticatedActive || !activeUid || !activeRole) return;
    const activePeriodSettingRef = doc(db, 'settings', 'active_period_id');

    const unsubscribe = onSnapshot(
      activePeriodSettingRef,
      async (snap) => {
        if (!snap.exists()) return;
        const remotePeriodId = String(snap.data().value || '').trim();
        if (!remotePeriodId || remotePeriodId === activePeriodIdRef.current) return;

        const currentProfile = profileRef.current;
        if (!currentProfile || currentProfile.approvalStatus !== 'active') return;

        activePeriodIdRef.current = remotePeriodId;
        setActivePeriodId(remotePeriodId);
        setDataLoading(true);
        try {
          const [freshPeriods, activeState] = await Promise.all([
            fetchPeriods(),
            fetchActivePeriodState(),
          ]);
          const matched = freshPeriods.find((p) => p.periodId === remotePeriodId);
          const nextName = matched?.periodName || activeState.activePeriodName;
          setPeriods(freshPeriods);
          setActivePeriode(nextName);
          await loadPeriodOperationalData(currentProfile, remotePeriodId);
          addToast(
            'info',
            'Periode Pengawasan Diperbarui',
            `Tampilan data kini beralih ke periode ${nextName}.`,
          );
        } catch (err) {
          addToast('error', 'Gagal Menyinkronkan Periode', extractFriendlyError(err));
        } finally {
          setDataLoading(false);
        }
      },
      () => {
        // Ignore transient listener disconnects gracefully
      },
    );

    return unsubscribe;
  }, [activeRole, activeUid, addToast, isAuthenticatedActive, loadPeriodOperationalData]);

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

  const handlePeriodsUpdated = useCallback(
    async (nextPeriodId?: string, nextPeriodName?: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile || currentProfile.approvalStatus !== 'active') return;

      setDataLoading(true);
      try {
        const freshPeriods = await fetchPeriods();
        setPeriods(freshPeriods);

        if (nextPeriodId && nextPeriodId !== activePeriodIdRef.current) {
          activePeriodIdRef.current = nextPeriodId;
          setActivePeriodId(nextPeriodId);
          const matched = freshPeriods.find((p) => p.periodId === nextPeriodId);
          setActivePeriode(nextPeriodName || matched?.periodName || activePeriode);
          await loadPeriodOperationalData(currentProfile, nextPeriodId);
        } else if (nextPeriodName) {
          setActivePeriode(nextPeriodName);
        }

        if (currentProfile.role === 'super_admin') {
          const auditSnap = await getDocs(query(collection(db, 'audit_log'), limit(300)));
          setAuditLogs(
            sortByCreatedDesc(
              auditSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) })),
            ),
          );
        }
      } catch (err) {
        addToast('error', 'Gagal Memuat Periode', extractFriendlyError(err));
      } finally {
        setDataLoading(false);
      }
    },
    [activePeriode, addToast, loadPeriodOperationalData],
  );

  const handleLegacyMigrated = useCallback(
    async (targetPeriodId: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      setDataLoading(true);
      try {
        const [migStatus, freshPeriods] = await Promise.all([
          detectLegacyMigrationStatus(),
          fetchPeriods(),
        ]);
        setLegacyStatus(migStatus);
        setPeriods(freshPeriods);
        if (targetPeriodId === activePeriodIdRef.current) {
          await loadPeriodOperationalData(currentProfile, targetPeriodId);
        }
        const auditSnap = await getDocs(query(collection(db, 'audit_log'), limit(300)));
        setAuditLogs(
          sortByCreatedDesc(
            auditSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) })),
          ),
        );
      } catch (err) {
        addToast('error', 'Gagal Memperbarui Data Migrasi', extractFriendlyError(err));
      } finally {
        setDataLoading(false);
      }
    },
    [addToast, loadPeriodOperationalData],
  );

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
                legacyStatus={legacyStatus}
                onNavigate={setActiveMenu}
              />
            )}
            {activeMenu === 'sekolah' && (
              <SekolahPage
                profile={activeProfile}
                schools={schools}
                periods={periods}
                activePeriodId={activePeriodId}
                activePeriode={activePeriode}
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
                periods={periods}
                activePeriodId={activePeriodId}
                activePeriode={activePeriode}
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
                periods={periods}
                activePeriodId={activePeriodId}
                activePeriode={activePeriode}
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
                activePeriodId={activePeriodId}
                onRefresh={handleRefresh}
                onToast={addToast}
              />
            )}
            {activeMenu === 'permohonan' && (
              <PermohonanPage
                profile={activeProfile}
                items={permohonanList}
                schools={schools}
                activePeriodId={activePeriodId}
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
                periods={periods}
                activePeriodId={activePeriodId}
                activePeriode={activePeriode}
                legacyStatus={legacyStatus}
                onProfileUpdated={handleRefresh}
                onPeriodChanged={handlePeriodsUpdated}
                onLegacyMigrated={handleLegacyMigrated}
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
