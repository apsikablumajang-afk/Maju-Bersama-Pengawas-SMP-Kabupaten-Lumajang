import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Download,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
  Pencil,
  Trash2,
  Eye,
  X,
  MapPin,
  School,
} from 'lucide-react';
import {
  KECAMATAN_LUMAJANG,
  NPSN_REGEX,
  type SchoolStatus,
  type Sekolah,
  type UserProfile,
} from '../types';
import {
  createSekolah,
  deleteSekolah,
  importSekolahBatch,
  updateSekolah,
  type SekolahInput,
} from '../lib/dataService';
import {
  downloadSekolahTemplate,
  exportSekolahExcel,
  exportSekolahPDF,
  parseSekolahExcel,
} from '../lib/exportUtils';
import { extractFriendlyError } from '../lib/firebase';
import { ConfirmModal } from './ConfirmModal';

interface SekolahPageProps {
  profile: UserProfile;
  schools: Sekolah[];
  activePeriodId: string;
  activePeriode: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

const EMPTY_FORM: SekolahInput = {
  npsn: '',
  namaSekolah: '',
  statusSekolah: 'Negeri',
  alamat: '',
  desa: '',
  kecamatan: 'Lumajang',
  namaKepalaSekolah: '',
  nomorHp: '',
  email: '',
  jumlahSiswa: 0,
  latitude: null,
  longitude: null,
  keterangan: '',
};

export function SekolahPage({
  profile,
  schools,
  activePeriodId,
  activePeriode,
  onRefresh,
  onToast,
}: SekolahPageProps) {
  const isAdmin = profile.role === 'super_admin';
  const fileRef = useRef<HTMLInputElement>(null);

  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');
  const [search, setSearch] = useState('');
  const [filterKec, setFilterKec] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterBinaan, setFilterBinaan] = useState('');
  const [onlyMySchools, setOnlyMySchools] = useState(false);

  const canEditSchool = (s: Sekolah) => isAdmin || s.assignedPengawasUid === profile.uid;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Sekolah | null>(null);
  const [form, setForm] = useState<SekolahInput>(EMPTY_FORM);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [detailSchool, setDetailSchool] = useState<Sekolah | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Sekolah | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [importPreview, setImportPreview] = useState<SekolahInput[] | null>(null);
  const [importing, setImporting] = useState(false);

  const myAssignedCount = useMemo(
    () => schools.filter((s) => s.assignedPengawasUid === profile.uid).length,
    [schools, profile.uid],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schools.filter((s) => {
      if (!isAdmin && onlyMySchools && s.assignedPengawasUid !== profile.uid) {
        return false;
      }
      if (q && !s.namaSekolah.toLowerCase().includes(q) && !s.npsn.toLowerCase().includes(q)) {
        return false;
      }
      if (filterKec && s.kecamatan !== filterKec) return false;
      if (filterStatus && s.statusSekolah !== filterStatus) return false;
      if (filterBinaan && s.statusBinaan !== filterBinaan) return false;
      return true;
    });
  }, [schools, search, filterKec, filterStatus, filterBinaan, isAdmin, onlyMySchools, profile.uid]);

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setLatInput('');
    setLngInput('');
    setFormOpen(true);
  };

  const openEdit = (s: Sekolah) => {
    if (!canEditSchool(s)) return;
    setEditing(s);
    setForm({
      npsn: s.npsn,
      namaSekolah: s.namaSekolah,
      statusSekolah: s.statusSekolah,
      alamat: s.alamat,
      desa: s.desa,
      kecamatan: s.kecamatan,
      namaKepalaSekolah: s.namaKepalaSekolah,
      nomorHp: s.nomorHp,
      email: s.email,
      jumlahSiswa: s.jumlahSiswa || 0,
      latitude: s.latitude,
      longitude: s.longitude,
      keterangan: s.keterangan,
    });
    setLatInput(s.latitude !== null && s.latitude !== undefined ? String(s.latitude) : '');
    setLngInput(s.longitude !== null && s.longitude !== undefined ? String(s.longitude) : '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing && !NPSN_REGEX.test(form.npsn.trim())) {
      onToast('warning', 'NPSN Tidak Valid', 'NPSN harus terdiri dari 8 hingga 10 digit angka.');
      return;
    }
    if (form.namaSekolah.trim().length < 2) {
      onToast('warning', 'Nama Sekolah Kosong', 'Isi nama satuan pendidikan terlebih dahulu.');
      return;
    }

    const lat = latInput.trim() === '' ? null : Number(latInput.trim());
    const lng = lngInput.trim() === '' ? null : Number(lngInput.trim());
    if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
      onToast('warning', 'Koordinat Tidak Valid', 'Pastikan latitude (-90 s.d. 90) dan longitude (-180 s.d. 180) berupa angka desimal valid.');
      return;
    }

    setSaving(true);
    try {
      const payload: SekolahInput = { ...form, latitude: lat, longitude: lng };
      if (editing) {
        if (!canEditSchool(editing)) {
          onToast('error', 'Akses Dibatasi', 'Anda hanya dapat mengubah data sekolah binaan yang ditugaskan kepada Anda.');
          return;
        }
        await updateSekolah(profile, editing, payload, activePeriodId);
        onToast('success', 'Data Sekolah Diperbarui', form.namaSekolah);
      } else {
        if (!isAdmin) {
          onToast('error', 'Akses Dibatasi', 'Hanya Super Admin yang dapat menambah data sekolah baru.');
          return;
        }
        await createSekolah(profile, payload, activePeriodId);
        onToast('success', 'Sekolah Ditambahkan', `${form.namaSekolah} berhasil disimpan.`);
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Gagal Menyimpan Data', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteSekolah(profile, deleteTarget, activePeriodId);
      onToast('success', 'Data Sekolah Dihapus', deleteTarget.namaSekolah);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Gagal Menghapus', extractFriendlyError(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const parsed = await parseSekolahExcel(file);
      if (parsed.length === 0) {
        onToast('warning', 'Berkas Kosong', 'Tidak ditemukan baris data sekolah yang valid dalam berkas Excel.');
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
      const result = await importSekolahBatch(profile, importPreview, activePeriodId);
      setImportPreview(null);
      await onRefresh();
      onToast(
        result.imported > 0 ? 'success' : 'warning',
        `Import Selesai: ${result.imported} sekolah berhasil`,
        result.skipped.length > 0 ? `${result.skipped.length} baris dilewati (duplikat atau NPSN tidak valid).` : undefined,
      );
    } catch (err) {
      onToast('error', 'Import Gagal', extractFriendlyError(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Data Satuan Pendidikan SMP
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {isAdmin
              ? `Periode ${activePeriode} · Menampilkan ${filtered.length} dari ${schools.length} sekolah`
              : `Periode ${activePeriode} · Menampilkan ${filtered.length} dari ${schools.length} sekolah · ${myAssignedCount} sekolah binaan dapat Anda perbarui`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportSekolahExcel(filtered)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            Excel
          </button>
          <button
            type="button"
            onClick={() =>
              exportSekolahPDF(
                filtered,
                isAdmin ? 'Daftar Satuan Pendidikan SMP Kabupaten Lumajang' : `Daftar Sekolah Binaan - ${profile.fullName}`,
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-red-700" />
            PDF
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={downloadSekolahTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Template
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Excel
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah Sekolah
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter & View Toggle Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama sekolah atau NPSN..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={filterKec}
            onChange={(e) => setFilterKec(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Semua Kecamatan</option>
            {KECAMATAN_LUMAJANG.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Negeri & Swasta</option>
            <option value="Negeri">Negeri</option>
            <option value="Swasta">Swasta</option>
          </select>
          <select
            value={filterBinaan}
            onChange={(e) => setFilterBinaan(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">Semua Status Binaan</option>
            <option value="Sudah Dibina">Sudah Dibina</option>
            <option value="Belum Dibina">Belum Dibina</option>
          </select>
          {!isAdmin && (
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setOnlyMySchools(false)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  !onlyMySchools ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua ({schools.length})
              </button>
              <button
                type="button"
                onClick={() => setOnlyMySchools(true)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  onlyMySchools ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Binaan Saya ({myAssignedCount})
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            aria-label="Tampilan tabel"
            className={`p-1.5 rounded-md transition-colors ${viewMode === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('card')}
            aria-label="Tampilan kartu"
            className={`p-1.5 rounded-md transition-colors ${viewMode === 'card' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Empty state */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <School className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-900 mb-1">Tidak ada data sekolah</p>
          <p className="text-xs text-slate-500">
            {schools.length === 0
              ? isAdmin
                ? 'Mulai dengan menambahkan sekolah baru atau mengimpor berkas Excel.'
                : 'Belum ada sekolah binaan yang ditugaskan kepada akun Anda.'
              : 'Ubah kata kunci pencarian atau filter untuk melihat hasil lainnya.'}
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">No</th>
                  <th className="px-4 py-3">NPSN</th>
                  <th className="px-4 py-3">Nama Sekolah</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Kecamatan</th>
                  <th className="px-4 py-3">Kepala Sekolah</th>
                  <th className="px-4 py-3 text-right">Siswa</th>
                  <th className="px-4 py-3">Status Binaan</th>
                  <th className="px-4 py-3">Pengawas Binaan</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">{s.npsn}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{s.namaSekolah}</p>
                      <p className="text-[11px] text-slate-500 truncate max-w-[240px]">
                        {s.desa ? `${s.desa} · ` : ''}{s.alamat || 'Alamat belum diisi'}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700 whitespace-nowrap">{s.statusSekolah}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-700 whitespace-nowrap">{s.kecamatan}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">
                      <p>{s.namaKepalaSekolah || '-'}</p>
                      {s.nomorHp && <p className="text-[11px] text-slate-500 font-mono">{s.nomorHp}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono tabular-nums text-slate-700 text-right">
                      {(s.jumlahSiswa || 0).toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`text-xs font-medium ${s.statusBinaan === 'Sudah Dibina' ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {s.statusBinaan}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">{s.assignedPengawasNama || '-'}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailSchool(s)}
                          title="Lihat detail"
                          className="p-1.5 text-slate-500 hover:text-navy-900 hover:bg-slate-100 rounded-md"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canEditSchool(s) && (
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            title={isAdmin ? 'Edit sekolah' : 'Edit sekolah binaan saya'}
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s)}
                            title="Hapus sekolah"
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((s) => (
            <div key={s.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                  <span className="font-mono tabular-nums">{s.npsn}</span>
                  <span>{s.statusSekolah}</span>
                </div>
                <h3 className="text-base font-semibold text-slate-900 leading-snug mb-1">
                  {s.namaSekolah}
                </h3>
                <p className="text-xs text-slate-600 flex items-center gap-1 mb-3">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{s.desa ? `${s.desa}, ` : ''}Kec. {s.kecamatan}</span>
                </p>
                <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Kepala Sekolah</span>
                    <span className="text-slate-800 truncate">{s.namaKepalaSekolah || '-'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Status Binaan</span>
                    <span className={s.statusBinaan === 'Sudah Dibina' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                      {s.statusBinaan}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Pengawas</span>
                    <span className="text-slate-800 truncate">{s.assignedPengawasNama || '-'}</span>
                  </div>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setDetailSchool(s)}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Lihat Profil
                </button>
                {(canEditSchool(s) || isAdmin) && (
                  <div className="flex items-center gap-1">
                    {canEditSchool(s) && (
                      <button
                        type="button"
                        onClick={() => openEdit(s)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded"
                      >
                        Edit
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Ubah Data Sekolah' : 'Tambah Data Sekolah Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-4">
              {!isAdmin && editing && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg px-3.5 py-2.5 text-xs text-blue-900">
                  Anda dapat memperbarui identitas dan koordinat sekolah binaan Anda. Perubahan NPSN atau penugasan pengawas hanya dilakukan oleh Super Admin.
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NPSN (8–10 digit) *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editing)}
                    value={form.npsn}
                    onChange={(e) => setForm({ ...form, npsn: e.target.value })}
                    placeholder="20521234"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status Sekolah *</label>
                  <select
                    value={form.statusSekolah}
                    onChange={(e) => setForm({ ...form, statusSekolah: e.target.value as SchoolStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Negeri">Negeri</option>
                    <option value="Swasta">Swasta</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Sekolah *</label>
                  <input
                    type="text"
                    required
                    value={form.namaSekolah}
                    onChange={(e) => setForm({ ...form, namaSekolah: e.target.value })}
                    placeholder="SMP Negeri 1 Lumajang"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alamat</label>
                  <input
                    type="text"
                    value={form.alamat}
                    onChange={(e) => setForm({ ...form, alamat: e.target.value })}
                    placeholder="Jl. ..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Desa / Kelurahan</label>
                  <input
                    type="text"
                    value={form.desa}
                    onChange={(e) => setForm({ ...form, desa: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan *</label>
                  <select
                    value={form.kecamatan}
                    onChange={(e) => setForm({ ...form, kecamatan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {KECAMATAN_LUMAJANG.map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kepala Sekolah</label>
                  <input
                    type="text"
                    value={form.namaKepalaSekolah}
                    onChange={(e) => setForm({ ...form, namaKepalaSekolah: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. HP Kepala Sekolah</label>
                  <input
                    type="text"
                    value={form.nomorHp}
                    onChange={(e) => setForm({ ...form, nomorHp: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email Sekolah</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jumlah Peserta Didik</label>
                  <input
                    type="number"
                    min={0}
                    value={form.jumlahSiswa}
                    onChange={(e) => setForm({ ...form, jumlahSiswa: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Latitude (opsional, untuk peta)</label>
                  <input
                    type="text"
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                    placeholder="-8.1335"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Longitude (opsional, untuk peta)</label>
                  <input
                    type="text"
                    value={lngInput}
                    onChange={(e) => setLngInput(e.target.value)}
                    placeholder="113.2248"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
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
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailSchool && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="text-xs font-mono text-slate-500 tabular-nums">NPSN {detailSchool.npsn} · {detailSchool.statusSekolah}</p>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">{detailSchool.namaSekolah}</h3>
              </div>
              <button type="button" onClick={() => setDetailSchool(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              {[
                ['Alamat', detailSchool.alamat || '-'],
                ['Desa / Kelurahan', detailSchool.desa || '-'],
                ['Kecamatan', detailSchool.kecamatan],
                ['Kepala Sekolah', detailSchool.namaKepalaSekolah || '-'],
                ['No. HP Kepsek', detailSchool.nomorHp || '-'],
                ['Email Sekolah', detailSchool.email || '-'],
                ['Jumlah Peserta Didik', (detailSchool.jumlahSiswa || 0).toLocaleString('id-ID')],
                ['Koordinat Peta', detailSchool.hasCoordinates ? `${detailSchool.latitude}, ${detailSchool.longitude}` : 'Belum tersedia'],
                ['Status Binaan', detailSchool.statusBinaan],
                ['Pengawas Binaan', detailSchool.assignedPengawasNama || '-'],
                ['Periode Penugasan', detailSchool.assignedPeriode || '-'],
                ['Keterangan', detailSchool.keterangan || '-'],
              ].map(([label, val]) => (
                <div key={label} className="py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500 shrink-0">{label}</span>
                  <span className="text-slate-900 text-right font-medium">{val}</span>
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setDetailSchool(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Import Preview Modal */}
      {importPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Pratinjau Import Excel Data Sekolah</h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {importPreview.length} baris ditemukan. Baris dengan NPSN duplikat atau tidak valid akan dilewati otomatis.
                </p>
              </div>
              <button type="button" onClick={() => setImportPreview(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-3">NPSN</th>
                    <th className="py-2 pr-3">Nama Sekolah</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Kecamatan</th>
                    <th className="py-2">Koordinat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importPreview.slice(0, 50).map((r, i) => (
                    <tr key={`${r.npsn}-${i}`}>
                      <td className="py-2 pr-3 font-mono">{r.npsn || '-'}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{r.namaSekolah}</td>
                      <td className="py-2 pr-3">{r.statusSekolah}</td>
                      <td className="py-2 pr-3">{r.kecamatan}</td>
                      <td className="py-2 font-mono">{r.latitude !== null && r.longitude !== null ? `${r.latitude}, ${r.longitude}` : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                disabled={importing}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing}
                className="px-5 py-2 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg disabled:opacity-60"
              >
                {importing ? 'Mengimpor...' : `Import ${importPreview.length} Sekolah`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Sekolah?"
        description={`Data "${deleteTarget?.namaSekolah}" (NPSN ${deleteTarget?.npsn}) akan dihapus secara permanen dari sistem. Tindakan ini dicatat di audit log.`}
        confirmLabel="Ya, Hapus"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
