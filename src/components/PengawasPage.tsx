import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Trash2,
  Eye,
  CheckCircle2,
  XCircle,
  UserCheck,
  UserX,
  X,
  Users,
  Link2,
  UserPlus,
  History,
} from 'lucide-react';
import {
  JABATAN_PENGAWAS_OPTIONS,
  JENJANG_OPTIONS,
  KECAMATAN_LUMAJANG,
  PANGKAT_GOLONGAN_OPTIONS,
  STATUS_LABELS,
  formatTimestamp,
  type ApprovalStatus,
  type Pengawas,
  type Sekolah,
  type SupervisionPeriod,
  type UserProfile,
} from '../types';
import {
  approveUserAccount,
  createPengawas,
  deletePengawas,
  importPengawasBatch,
  rejectUserAccount,
  setPengawasStatus,
  syncActiveUsersToPeriod,
  updatePengawas,
  type PengawasInput,
} from '../lib/dataService';
import {
  downloadPengawasTemplate,
  exportPengawasExcel,
  exportPengawasPDF,
  parsePengawasExcel,
} from '../lib/exportUtils';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';
import { PullPeriodDataModal } from './PullPeriodDataModal';

interface PengawasPageProps {
  profile: UserProfile;
  pengawasList: Pengawas[];
  usersList: UserProfile[];
  schools: Sekolah[];
  periods: SupervisionPeriod[];
  activePeriodId: string;
  activePeriode: string;
  onOpenAccessLink?: (target?: Pengawas) => void;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

const EMPTY_FORM: PengawasInput = {
  nip: '',
  nama: '',
  pangkat: 'Pembina (IV/a)',
  jabatan: 'Pengawas Sekolah Ahli Madya',
  jenjang: 'SMP',
  email: '',
  nomorHp: '',
  kecamatanTugas: 'Lumajang',
  status: 'active',
  keterangan: '',
};

export function PengawasPage({
  profile,
  pengawasList,
  usersList,
  schools,
  periods,
  activePeriodId,
  activePeriode,
  onOpenAccessLink,
  onRefresh,
  onToast,
}: PengawasPageProps) {
  const isAdmin = profile.role === 'super_admin';
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'daftar' | 'persetujuan'>('daftar');
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Pengawas | null>(null);
  const [form, setForm] = useState<PengawasInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [detailPengawas, setDetailPengawas] = useState<Pengawas | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Pengawas | null>(null);
  const [rejectTarget, setRejectTarget] = useState<UserProfile | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [importPreview, setImportPreview] = useState<PengawasInput[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [syncingUsers, setSyncingUsers] = useState(false);
  const [pullModalOpen, setPullModalOpen] = useState(false);

  const countByPengawas = useMemo(() => {
    const map = new Map<string, number>();
    schools.forEach((s) => {
      if (s.assignedPengawasId) {
        map.set(s.assignedPengawasId, (map.get(s.assignedPengawasId) || 0) + 1);
      }
    });
    return map;
  }, [schools]);

  const pendingUsers = useMemo(
    () => usersList.filter((u) => u.role === 'pengawas' && u.approvalStatus === 'pending'),
    [usersList],
  );

  const missingActiveUsersCount = useMemo(() => {
    const existingUids = new Set(pengawasList.map((p) => p.userId).filter(Boolean));
    return usersList.filter(
      (u) => u.role === 'pengawas' && u.approvalStatus === 'active' && !existingUids.has(u.uid),
    ).length;
  }, [usersList, pengawasList]);

  const filteredPengawas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pengawasList.filter((p) => {
      if (q && !p.nama.toLowerCase().includes(q) && !p.nip.toLowerCase().includes(q)) {
        return false;
      }
      if (filterStatus && p.status !== filterStatus) return false;
      return true;
    });
  }, [pengawasList, search, filterStatus]);

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (p: Pengawas) => {
    setEditing(p);
    setForm({
      nip: p.nip,
      nama: p.nama,
      pangkat: p.pangkat || 'Pembina (IV/a)',
      jabatan: p.jabatan || 'Pengawas Sekolah Ahli Madya',
      jenjang: p.jenjang || 'SMP',
      email: p.email,
      nomorHp: p.nomorHp,
      kecamatanTugas: p.kecamatanTugas,
      status: p.status,
      keterangan: p.keterangan,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await updatePengawas(profile, editing, form, activePeriodId);
        onToast('success', 'Data Pengawas Diperbarui', form.nama);
      } else {
        await createPengawas(profile, form, activePeriodId);
        onToast('success', 'Pengawas Ditambahkan', form.nama);
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Gagal Menyimpan', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (u: UserProfile) => {
    setBusyId(u.uid);
    try {
      await approveUserAccount(profile, u, activePeriodId);
      await onRefresh();
      onToast('success', 'Akun Disetujui', `${u.fullName} kini aktif sebagai Pengawas Sekolah.`);
    } catch (err) {
      onToast('error', 'Gagal Menyetujui Akun', extractFriendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      onToast('warning', 'Alasan Wajib Diisi', 'Tuliskan alasan penolakan untuk pemberitahuan kepada pengawas.');
      return;
    }
    setBusyId(rejectTarget.uid);
    try {
      await rejectUserAccount(profile, rejectTarget, rejectReason);
      setRejectTarget(null);
      setRejectReason('');
      await onRefresh();
      onToast('info', 'Pendaftaran Ditolak', 'Pemberitahuan penolakan telah dikirim kepada pemohon.');
    } catch (err) {
      onToast('error', 'Gagal Menolak Akun', extractFriendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (p: Pengawas) => {
    const nextStatus: ApprovalStatus = p.status === 'active' ? 'inactive' : 'active';
    setBusyId(p.id);
    try {
      await setPengawasStatus(profile, p, nextStatus, activePeriodId);
      await onRefresh();
      onToast(
        'success',
        nextStatus === 'active' ? 'Pengawas Diaktifkan' : 'Pengawas Dinonaktifkan',
        p.nama,
      );
    } catch (err) {
      onToast('error', 'Gagal Mengubah Status', extractFriendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await deletePengawas(profile, deleteTarget, activePeriodId);
      setDeleteTarget(null);
      await onRefresh();
      onToast('success', 'Data Pengawas Dihapus', deleteTarget.nama);
    } catch (err) {
      onToast('error', 'Gagal Menghapus', extractFriendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const parsed = await parsePengawasExcel(file);
      if (parsed.length === 0) {
        onToast('warning', 'Berkas Kosong', 'Tidak ditemukan data pengawas valid dalam berkas Excel.');
        return;
      }
      setImportPreview(parsed);
    } catch (err) {
      onToast('error', 'Gagal Membaca Excel', extractFriendlyError(err));
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    setImporting(true);
    try {
      const result = await importPengawasBatch(profile, importPreview, activePeriodId);
      setImportPreview(null);
      await onRefresh();
      onToast(
        result.imported > 0 ? 'success' : 'warning',
        `Import Selesai: ${result.imported} pengawas ditambahkan`,
        result.skipped.length > 0 ? `${result.skipped.length} baris dilewati.` : undefined,
      );
    } catch (err) {
      onToast('error', 'Import Gagal', extractFriendlyError(err));
    } finally {
      setImporting(false);
    }
  };

  const handleSyncActiveUsers = async () => {
    setSyncingUsers(true);
    try {
      const added = await syncActiveUsersToPeriod(profile, activePeriodId, usersList, pengawasList);
      await onRefresh();
      if (added > 0) {
        onToast(
          'success',
          'Akun Aktif Ditambahkan',
          `${added} akun pengawas aktif ditambahkan ke periode ${activePeriode}.`,
        );
      } else {
        onToast('info', 'Sudah Sinkron', `Seluruh akun aktif sudah tercatat di periode ${activePeriode}.`);
      }
    } catch (err) {
      onToast('error', 'Gagal Menarik Akun', extractFriendlyError(err));
    } finally {
      setSyncingUsers(false);
    }
  };

  const detailSchools = useMemo(
    () => (detailPengawas ? schools.filter((s) => s.assignedPengawasId === detailPengawas.id) : []),
    [detailPengawas, schools],
  );

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {isAdmin ? (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('daftar')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'daftar' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Data Pengawas ({pengawasList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('persetujuan')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                tab === 'persetujuan' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Persetujuan Pendaftaran</span>
              {pendingUsers.length > 0 && (
                <span className="px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded bg-amber-500 text-navy-950 font-bold">
                  {pendingUsers.length}
                </span>
              )}
            </button>
          </div>
        ) : (
          <div>
            <h2 className="text-lg font-bold text-slate-900">Direktori Pengawas Sekolah</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Periode {activePeriode} · Mode Lihat Saja · {pengawasList.length} pengawas terdaftar di Kabupaten Lumajang
            </p>
          </div>
        )}

        {tab === 'daftar' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportPengawasExcel(filteredPengawas, countByPengawas)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportPengawasPDF(filteredPengawas, countByPengawas)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-red-700" />
              PDF
            </button>
            {isAdmin && (
              <>
                {missingActiveUsersCount > 0 && (
                  <button
                    type="button"
                    disabled={syncingUsers}
                    onClick={handleSyncActiveUsers}
                    title={`Tambahkan ${missingActiveUsersCount} akun pengawas aktif ke periode ${activePeriode}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-60 whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {syncingUsers ? 'Menambahkan...' : `Tarik Akun Aktif (${missingActiveUsersCount})`}
                  </button>
                )}
                {onOpenAccessLink && (
                  <button
                    type="button"
                    onClick={() => onOpenAccessLink()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Tautan Akses
                  </button>
                )}
                <button
                  type="button"
                  onClick={downloadPengawasTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template
                </button>
                <button
                  type="button"
                  onClick={() => setPullModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  Tarik Periode
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Excel
                </button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileChange} />
                <button
                  type="button"
                  onClick={openAdd}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Pengawas
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: Daftar Pengawas */}
      {!isAdmin || tab === 'daftar' ? (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau NIP pengawas..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Dinonaktifkan</option>
            </select>
          </div>

          {filteredPengawas.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <Users className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-900 mb-1">Belum ada data pengawas</p>
              <p className="text-xs text-slate-500">Tambahkan pengawas secara manual, import Excel, atau setujui pendaftar baru.</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3">No</th>
                      <th className="px-4 py-3">Nama & NIP</th>
                      <th className="px-4 py-3">Pangkat / Jabatan</th>
                      {isAdmin && <th className="px-4 py-3">Kontak</th>}
                      <th className="px-4 py-3">Wilayah Tugas</th>
                      <th className="px-4 py-3 text-center">Binaan</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPengawas.map((p, idx) => {
                      const count = countByPengawas.get(p.id) || 0;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">{idx + 1}</td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-slate-900">{p.nama}</p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">NIP. {p.nip}</p>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-700">
                            <p>{p.pangkat || '-'}</p>
                            <p className="text-[11px] text-slate-500">{p.jabatan || '-'}</p>
                          </td>
                          {isAdmin && (
                            <td className="px-4 py-2.5 text-xs text-slate-700">
                              <p>{p.email || '-'}</p>
                              <p className="text-[11px] text-slate-500 font-mono">{p.nomorHp || '-'}</p>
                              {p.email && p.status === 'active' && (
                                <p className={`text-[10px] mt-0.5 ${p.userId ? 'text-emerald-700' : 'text-blue-700'}`}>
                                  {p.userId ? 'Akun terhubung' : 'Siap login langsung'}
                                </p>
                              )}
                            </td>
                          )}
                          <td className="px-4 py-2.5 text-xs text-slate-700">{p.kecamatanTugas || '-'}</td>
                          <td className="px-4 py-2.5 text-center font-mono text-xs font-semibold tabular-nums text-navy-900">
                            {count}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className={`text-xs font-medium ${p.status === 'active' ? 'text-emerald-700' : 'text-slate-500'}`}>
                              {STATUS_LABELS[p.status]}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setDetailPengawas(p)}
                                title="Lihat profil & sekolah binaan"
                                className="p-1.5 text-slate-500 hover:text-navy-900 hover:bg-slate-100 rounded-md"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {isAdmin && (
                                <>
                                  {onOpenAccessLink && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenAccessLink(p)}
                                      title="Salin tautan akses untuk pengawas ini"
                                      className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                                    >
                                      <Link2 className="w-4 h-4" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEdit(p)}
                                    title="Edit pengawas"
                                    className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === p.id}
                                    onClick={() => handleToggleStatus(p)}
                                    title={p.status === 'active' ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                                    className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-md disabled:opacity-50"
                                  >
                                    {p.status === 'active' ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(p)}
                                    title="Hapus pengawas"
                                    className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        /* TAB 2: Persetujuan Pendaftaran Akun */
        <div className="space-y-4">
          {pendingUsers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-900 mb-1">Tidak Ada Pendaftaran Menunggu</p>
              <p className="text-xs text-slate-500">Semua permohonan pendaftaran pengawas sekolah telah diproses.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingUsers.map((u) => (
                <div key={u.uid} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div>
                        <p className="text-xs font-medium text-amber-700 mb-0.5">Menunggu Persetujuan</p>
                        <h3 className="text-base font-bold text-slate-900">{u.fullName}</h3>
                      </div>
                      <span className="text-[11px] text-slate-500 whitespace-nowrap">
                        {formatTimestamp(u.createdAt)}
                      </span>
                    </div>
                    <div className="space-y-1.5 text-xs border-t border-b border-slate-100 py-3 mb-4">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">NIP</span>
                        <span className="font-mono tabular-nums text-slate-900">{u.nip || '-'}</span>
                      </div>
                      {u.nik && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">NIK</span>
                          <span className="font-mono tabular-nums text-slate-900">{u.nik}</span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Pangkat / Golongan</span>
                        <span className="text-slate-900">{u.pangkat || '-'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Jabatan / Jenjang</span>
                        <span className="text-slate-900 text-right">{u.jabatan} · {u.jenjang}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Email Terverifikasi</span>
                        <span className="text-slate-900 truncate">{u.email}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">No. HP / WA</span>
                        <span className="font-mono text-slate-900">{u.nomorHp || '-'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Kecamatan Tugas</span>
                        <span className="text-slate-900">{u.kecamatanTugas || '-'}</span>
                      </div>
                      {u.keterangan && (
                        <div className="pt-1.5 text-slate-600">
                          <span className="text-slate-400">Catatan: </span>{u.keterangan}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busyId === u.uid}
                      onClick={() => handleApprove(u)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Setujui Akun
                    </button>
                    <button
                      type="button"
                      disabled={busyId === u.uid}
                      onClick={() => {
                        setRejectTarget(u);
                        setRejectReason('');
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 bg-white border border-red-300 hover:bg-red-50 rounded-lg disabled:opacity-60"
                    >
                      <XCircle className="w-4 h-4" />
                      Tolak
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Data Pengawas' : 'Tambah Pengawas Sekolah'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={form.nama}
                    onChange={(e) => setForm({ ...form, nama: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NIP *</label>
                  <input
                    type="text"
                    required
                    value={form.nip}
                    onChange={(e) => setForm({ ...form, nip: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status Akun</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as ApprovalStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="active">Aktif</option>
                    <option value="inactive">Dinonaktifkan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pangkat / Golongan</label>
                  <select
                    value={form.pangkat}
                    onChange={(e) => setForm({ ...form, pangkat: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {PANGKAT_GOLONGAN_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jabatan</label>
                  <select
                    value={form.jabatan}
                    onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {JABATAN_PENGAWAS_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email (Login Google)</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="contoh@gmail.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Email ini otomatis dapat langsung login tanpa menunggu persetujuan saat status Aktif.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nomor HP / WA</label>
                  <input
                    type="text"
                    value={form.nomorHp}
                    onChange={(e) => setForm({ ...form, nomorHp: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jenjang</label>
                  <select
                    value={form.jenjang}
                    onChange={(e) => setForm({ ...form, jenjang: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {JENJANG_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan Wilayah Tugas</label>
                  <select
                    value={form.kecamatanTugas}
                    onChange={(e) => setForm({ ...form, kecamatanTugas: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">-- Pilih Kecamatan --</option>
                    {KECAMATAN_LUMAJANG.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan</label>
                  <textarea
                    rows={2}
                    value={form.keterangan}
                    onChange={(e) => setForm({ ...form, keterangan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div className="pt-4 border-t border-slate-200 flex justify-end gap-2.5">
                <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                  Batal
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60">
                  {saving ? 'Menyimpan...' : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Profile & Assigned Schools Modal */}
      {detailPengawas && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-slate-500 tabular-nums">NIP. {detailPengawas.nip}</p>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">{detailPengawas.nama}</h3>
              </div>
              <button type="button" onClick={() => setDetailPengawas(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="divide-y divide-slate-100 text-sm">
                {[
                  ['Pangkat / Golongan', detailPengawas.pangkat || '-'],
                  ['Jabatan', detailPengawas.jabatan || '-'],
                  ['Jenjang', detailPengawas.jenjang || 'SMP'],
                  ...(isAdmin || detailPengawas.userId === profile.uid
                    ? [
                        ['Email', detailPengawas.email || '-'],
                        ['No. HP / WA', detailPengawas.nomorHp || '-'],
                      ]
                    : []),
                  ['Kecamatan Tugas', detailPengawas.kecamatanTugas || '-'],
                  ['Status Akun', STATUS_LABELS[detailPengawas.status]],
                ].map(([l, v]) => (
                  <div key={l} className="py-2 flex justify-between gap-4">
                    <span className="text-slate-500">{l}</span>
                    <span className="text-slate-900 font-medium text-right">{v}</span>
                  </div>
                ))}
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Sekolah Binaan ({detailSchools.length})
                </h4>
                {detailSchools.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada sekolah binaan yang ditugaskan.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {detailSchools.map((s) => (
                      <li key={s.id} className="px-3.5 py-2.5 flex justify-between gap-3 text-xs">
                        <div>
                          <p className="font-medium text-slate-900">{s.namaSekolah}</p>
                          <p className="text-slate-500">{s.statusSekolah} · Kec. {s.kecamatan}</p>
                        </div>
                        <span className="font-mono text-slate-500 shrink-0">{s.npsn}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900 mb-1">Tolak Pendaftaran Akun</h3>
            <p className="text-xs text-slate-600 mb-4">
              Berikan alasan penolakan untuk <span className="font-semibold text-slate-900">{rejectTarget.fullName}</span> agar dapat diperbaiki.
            </p>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Contoh: NIP tidak sesuai dengan data kepegawaian Dinas Pendidikan."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                Batal
              </button>
              <button
                type="button"
                disabled={busyId === rejectTarget.uid}
                onClick={handleRejectConfirm}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-60"
              >
                Kirim Penolakan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Import Preview */}
      {importPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Pratinjau Import Excel Pengawas</h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{importPreview.length} baris ditemukan.</p>
              </div>
              <button type="button" onClick={() => setImportPreview(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-3">NIP</th>
                    <th className="py-2 pr-3">Nama</th>
                    <th className="py-2 pr-3">Pangkat</th>
                    <th className="py-2">Email</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importPreview.slice(0, 50).map((r, i) => (
                    <tr key={`${r.nip}-${i}`}>
                      <td className="py-2 pr-3 font-mono">{r.nip}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{r.nama}</td>
                      <td className="py-2 pr-3">{r.pangkat}</td>
                      <td className="py-2">{r.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
              <button type="button" onClick={() => setImportPreview(null)} className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg">
                Batal
              </button>
              <button type="button" disabled={importing} onClick={handleConfirmImport} className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60">
                {importing ? 'Mengimpor...' : `Import ${importPreview.length} Pengawas`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pull Data from Previous Period */}
      {isAdmin && (
        <PullPeriodDataModal
          open={pullModalOpen}
          mode="pengawas"
          actor={profile}
          periods={periods}
          activePeriodId={activePeriodId}
          activePeriode={activePeriode}
          currentSchools={schools}
          currentPengawas={pengawasList}
          onClose={() => setPullModalOpen(false)}
          onSuccess={onRefresh}
          onToast={onToast}
        />
      )}

      {/* Delete Confirm */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Pengawas?"
        description={`Data pengawas "${deleteTarget?.nama}" (NIP ${deleteTarget?.nip}) akan dihapus dari direktori. Jika hanya ingin menangguhkan akses, gunakan tombol Nonaktifkan.`}
        confirmLabel="Ya, Hapus"
        loading={busyId === deleteTarget?.id}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
