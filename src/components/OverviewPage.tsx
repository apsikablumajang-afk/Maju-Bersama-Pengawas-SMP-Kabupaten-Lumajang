import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  School,
  Building2,
  Landmark,
  Users,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  UserCheck,
  Clock,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import {
  KECAMATAN_LUMAJANG,
  type NavMenuKey,
  type Pengawas,
  type Pengumuman,
  type Sekolah,
  type UserProfile,
} from '../types';

const BANNER_IMAGE = '/src/assets/images/lumajang_semeru_overview_1798364364655.jpg';

interface OverviewPageProps {
  profile: UserProfile;
  schools: Sekolah[];
  pengawasList: Pengawas[];
  usersList: UserProfile[];
  pengumumanList: Pengumuman[];
  activePeriode: string;
  onNavigate: (key: NavMenuKey) => void;
}

export function OverviewPage({
  profile,
  schools,
  pengawasList,
  usersList,
  pengumumanList,
  activePeriode,
  onNavigate,
}: OverviewPageProps) {
  const isAdmin = profile.role === 'super_admin';

  const [filterKec, setFilterKec] = useState('');
  const [filterPengawas, setFilterPengawas] = useState('');
  const [filterStatusBinaan, setFilterStatusBinaan] = useState('');
  const [filterStatusSekolah, setFilterStatusSekolah] = useState('');

  const filteredSchools = useMemo(() => {
    return schools.filter((s) => {
      if (filterKec && s.kecamatan !== filterKec) return false;
      if (filterPengawas && s.assignedPengawasId !== filterPengawas) return false;
      if (filterStatusBinaan && s.statusBinaan !== filterStatusBinaan) return false;
      if (filterStatusSekolah && s.statusSekolah !== filterStatusSekolah) return false;
      return true;
    });
  }, [schools, filterKec, filterPengawas, filterStatusBinaan, filterStatusSekolah]);

  const stats = useMemo(() => {
    const totalSekolah = filteredSchools.length;
    const totalNegeri = filteredSchools.filter((s) => s.statusSekolah === 'Negeri').length;
    const totalSwasta = filteredSchools.filter((s) => s.statusSekolah === 'Swasta').length;
    const sudahDibina = filteredSchools.filter((s) => s.statusBinaan === 'Sudah Dibina').length;
    const belumDibina = totalSekolah - sudahDibina;
    const kecamatanSet = new Set(
      filteredSchools.filter((s) => s.kecamatan).map((s) => s.kecamatan),
    );
    const totalPengawas = pengawasList.length;
    const pengawasAktif = pengawasList.filter((p) => p.status === 'active').length;
    const pendingUsers = usersList.filter((u) => u.approvalStatus === 'pending').length;

    return {
      totalSekolah,
      totalNegeri,
      totalSwasta,
      sudahDibina,
      belumDibina,
      kecamatanTerpetakan: kecamatanSet.size,
      totalPengawas,
      pengawasAktif,
      pendingUsers,
    };
  }, [filteredSchools, pengawasList, usersList]);

  // Chart 1: Sekolah binaan per pengawas
  const perPengawasChart = useMemo(() => {
    const countMap = new Map<string, number>();
    filteredSchools.forEach((s) => {
      if (s.assignedPengawasId) {
        countMap.set(s.assignedPengawasId, (countMap.get(s.assignedPengawasId) || 0) + 1);
      }
    });
    return pengawasList
      .filter((p) => p.status === 'active')
      .map((p) => ({
        name: p.nama.length > 18 ? `${p.nama.slice(0, 18)}…` : p.nama,
        fullName: p.nama,
        jumlah: countMap.get(p.id) || 0,
      }))
      .sort((a, b) => b.jumlah - a.jumlah)
      .slice(0, 12);
  }, [filteredSchools, pengawasList]);

  // Chart 2: Distribusi per kecamatan
  const perKecamatanChart = useMemo(() => {
    const map = new Map<string, { negeri: number; swasta: number }>();
    filteredSchools.forEach((s) => {
      const current = map.get(s.kecamatan) || { negeri: 0, swasta: 0 };
      if (s.statusSekolah === 'Negeri') current.negeri += 1;
      else current.swasta += 1;
      map.set(s.kecamatan, current);
    });
    return Array.from(map.entries())
      .map(([kecamatan, val]) => ({
        kecamatan,
        Negeri: val.negeri,
        Swasta: val.swasta,
        total: val.negeri + val.swasta,
      }))
      .sort((a, b) => b.total - a.total);
  }, [filteredSchools]);

  // Chart 3: Negeri vs Swasta
  const statusPieData = useMemo(
    () => [
      { name: 'Negeri', value: stats.totalNegeri },
      { name: 'Swasta', value: stats.totalSwasta },
    ],
    [stats.totalNegeri, stats.totalSwasta],
  );

  // Chart 4: Sudah vs Belum Dibina
  const binaanPieData = useMemo(
    () => [
      { name: 'Sudah Dibina', value: stats.sudahDibina },
      { name: 'Belum Dibina', value: stats.belumDibina },
    ],
    [stats.sudahDibina, stats.belumDibina],
  );

  const hasFilters = Boolean(filterKec || filterPengawas || filterStatusBinaan || filterStatusSekolah);

  const latestAnnouncements = useMemo(
    () => pengumumanList.filter((p) => p.status === 'dipublikasikan').slice(0, 3),
    [pengumumanList],
  );

  // Pengawas personal dashboard view
  if (!isAdmin) {
    const myNegeri = schools.filter((s) => s.statusSekolah === 'Negeri').length;
    const mySwasta = schools.filter((s) => s.statusSekolah === 'Swasta').length;
    const myKecCount = new Set(schools.map((s) => s.kecamatan)).size;
    const totalSiswa = schools.reduce((sum, s) => sum + (s.jumlahSiswa || 0), 0);

    return (
      <div className="space-y-6">
        <div className="relative rounded-xl overflow-hidden bg-navy-900 text-white min-h-[168px] flex items-end">
          <img
            src={BANNER_IMAGE}
            alt="Lanskap Kabupaten Lumajang"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-45"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-900/55 to-transparent" />
          <div className="relative z-10 p-6 sm:p-8 w-full flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-blue-200 mb-1">
                Dashboard Pengawas Sekolah · Periode {activePeriode}
              </p>
              <h2 className="text-2xl font-bold tracking-tight">{profile.fullName}</h2>
              <p className="text-sm text-slate-200 mt-1">
                {profile.jabatan || 'Pengawas Sekolah SMP'} · NIP <span className="font-mono">{profile.nip || '-'}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('laporan')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-white text-navy-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Unduh Daftar Binaan
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Sekolah Binaan Saya" value={schools.length} icon={<School className="w-5 h-5 text-navy-800" />} />
          <StatCard label="Sekolah Negeri" value={myNegeri} icon={<Landmark className="w-5 h-5 text-blue-700" />} />
          <StatCard label="Sekolah Swasta" value={mySwasta} icon={<Building2 className="w-5 h-5 text-slate-600" />} />
          <StatCard label="Kecamatan Binaan" value={myKecCount} sub={`${totalSiswa.toLocaleString('id-ID')} peserta didik`} icon={<MapPin className="w-5 h-5 text-emerald-700" />} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-base font-semibold text-slate-900">Daftar Sekolah Binaan</h3>
              <button
                type="button"
                onClick={() => onNavigate('sekolah')}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Lihat semua
              </button>
            </div>
            {schools.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Belum ada sekolah binaan yang ditetapkan untuk akun Anda pada periode ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                      <th className="py-2.5 pr-3">NPSN</th>
                      <th className="py-2.5 pr-3">Nama Sekolah</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3">Kecamatan</th>
                      <th className="py-2.5">Kepala Sekolah</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {schools.slice(0, 8).map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums text-slate-600">{s.npsn}</td>
                        <td className="py-2.5 pr-3 font-medium text-slate-900">{s.namaSekolah}</td>
                        <td className="py-2.5 pr-3 text-slate-600">{s.statusSekolah}</td>
                        <td className="py-2.5 pr-3 text-slate-600">{s.kecamatan}</td>
                        <td className="py-2.5 text-slate-600">{s.namaKepalaSekolah || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-base font-semibold text-slate-900">Pengumuman Terbaru</h3>
              <button
                type="button"
                onClick={() => onNavigate('pengumuman')}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Selengkapnya
              </button>
            </div>
            {latestAnnouncements.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">Belum ada pengumuman resmi.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {latestAnnouncements.map((p) => (
                  <div key={p.id} className="py-3 first:pt-0 last:pb-0">
                    <p className="text-xs text-slate-500 mb-1">{p.tanggalPublikasi}</p>
                    <p className="text-sm font-semibold text-slate-900">{p.judul}</p>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">{p.isi}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Super Admin Overview Dashboard
  return (
    <div className="space-y-6">
      {/* Subtle institutional hero banner */}
      <div className="relative rounded-xl overflow-hidden bg-navy-900 text-white min-h-[144px] flex items-end">
        <img
          src={BANNER_IMAGE}
          alt="Kabupaten Lumajang dan Gunung Semeru"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950/90 via-navy-900/70 to-navy-900/40" />
        <div className="relative z-10 p-6 w-full flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-blue-200 mb-1">
              Dinas Pendidikan dan Kebudayaan Kabupaten Lumajang · Periode {activePeriode}
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
              Ringkasan Wilayah Pengawasan SMP
            </h2>
          </div>
          {stats.pendingUsers > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('pengawas')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 text-navy-950 rounded-lg hover:bg-amber-400 transition-colors whitespace-nowrap"
            >
              <Clock className="w-4 h-4" />
              {stats.pendingUsers} Pendaftaran Menunggu Persetujuan
            </button>
          )}
        </div>
      </div>

      {/* Warning banner when schools lack assigned supervisor */}
      {schools.length > 0 && stats.belumDibina > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
            <span>
              Terdapat <span className="font-semibold font-mono tabular-nums">{stats.belumDibina}</span> sekolah SMP yang belum memiliki pengawas binaan aktif.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pembagian')}
            className="text-xs font-semibold text-amber-900 hover:underline whitespace-nowrap"
          >
            Atur Pembagian Wilayah →
          </button>
        </div>
      )}

      {/* Empty database prompt */}
      {schools.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <School className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900 mb-1">
            Basis Data Sekolah Masih Kosong
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
            Tambahkan data satuan pendidikan SMP Kabupaten Lumajang secara manual atau import langsung dari berkas Excel.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('sekolah')}
              className="px-4 py-2 text-sm font-medium text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Kelola / Import Data Sekolah
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pengawas')}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Kelola Data Pengawas
            </button>
          </div>
        </div>
      )}

      {/* 9 Required Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatCard label="Total Sekolah SMP" value={stats.totalSekolah} icon={<School className="w-4 h-4 text-navy-800" />} />
        <StatCard label="Sekolah Negeri" value={stats.totalNegeri} icon={<Landmark className="w-4 h-4 text-blue-700" />} />
        <StatCard label="Sekolah Swasta" value={stats.totalSwasta} icon={<Building2 className="w-4 h-4 text-slate-600" />} />
        <StatCard label="Sudah Memiliki Pengawas" value={stats.sudahDibina} accent="green" icon={<CheckCircle2 className="w-4 h-4 text-emerald-700" />} />
        <StatCard label="Belum Memiliki Pengawas" value={stats.belumDibina} accent={stats.belumDibina > 0 ? 'amber' : undefined} icon={<AlertTriangle className="w-4 h-4 text-amber-700" />} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Pengawas Sekolah" value={stats.totalPengawas} icon={<Users className="w-4 h-4 text-navy-800" />} />
        <StatCard label="Akun Pengawas Aktif" value={stats.pengawasAktif} accent="green" icon={<UserCheck className="w-4 h-4 text-emerald-700" />} />
        <StatCard label="Kecamatan Terpetakan" value={stats.kecamatanTerpetakan} sub="dari 21 kecamatan" icon={<MapPin className="w-4 h-4 text-blue-700" />} />
        <StatCard label="Menunggu Persetujuan" value={stats.pendingUsers} accent={stats.pendingUsers > 0 ? 'amber' : undefined} icon={<Clock className="w-4 h-4 text-amber-700" />} />
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold text-slate-600 mr-1">Filter:</span>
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
          value={filterPengawas}
          onChange={(e) => setFilterPengawas(e.target.value)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">Semua Pengawas</option>
          {pengawasList.map((p) => (
            <option key={p.id} value={p.id}>{p.nama}</option>
          ))}
        </select>
        <select
          value={filterStatusBinaan}
          onChange={(e) => setFilterStatusBinaan(e.target.value)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">Semua Status Pembagian</option>
          <option value="Sudah Dibina">Sudah Dibina</option>
          <option value="Belum Dibina">Belum Dibina</option>
        </select>
        <select
          value={filterStatusSekolah}
          onChange={(e) => setFilterStatusSekolah(e.target.value)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">Negeri & Swasta</option>
          <option value="Negeri">Negeri</option>
          <option value="Swasta">Swasta</option>
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setFilterKec('');
              setFilterPengawas('');
              setFilterStatusBinaan('');
              setFilterStatusSekolah('');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        )}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">
            Jumlah Sekolah Binaan per Pengawas
          </h3>
          {perPengawasChart.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Belum ada data pengawas aktif untuk ditampilkan.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={perPengawasChart} margin={{ top: 8, right: 12, left: -16, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} angle={-25} textAnchor="end" interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val) => [`${val} sekolah`, 'Sekolah Binaan']}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                  />
                  <Bar dataKey="jumlah" fill="#0c2340" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">
            Distribusi Sekolah berdasarkan Kecamatan
          </h3>
          {perKecamatanChart.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Belum ada data sekolah untuk ditampilkan.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={perKecamatanChart} margin={{ top: 8, right: 12, left: -16, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="kecamatan" tick={{ fontSize: 10, fill: '#475569' }} angle={-35} textAnchor="end" interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Negeri" stackId="a" fill="#0c2340" />
                  <Bar dataKey="Swasta" stackId="a" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">
            Komposisi Sekolah Negeri & Swasta
          </h3>
          {stats.totalSekolah === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              Belum ada data sekolah.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    <Cell fill="#0c2340" />
                    <Cell fill="#2563eb" />
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">
            Persentase Cakupan Pengawasan Sekolah
          </h3>
          {stats.totalSekolah === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              Belum ada data sekolah.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={binaanPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    <Cell fill="#15803d" />
                    <Cell fill="#d97706" />
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Summary table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-base font-semibold text-slate-900">
            Ringkasan Pembagian Wilayah Pengawasan
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('pembagian')}
            className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
          >
            Kelola Pembagian Binaan →
          </button>
        </div>

        {filteredSchools.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            Tidak ada data sekolah sesuai filter yang dipilih.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">No</th>
                  <th className="py-2.5 pr-3">NPSN</th>
                  <th className="py-2.5 pr-3">Nama Sekolah</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Kecamatan</th>
                  <th className="py-2.5 pr-3">Status Binaan</th>
                  <th className="py-2.5">Pengawas Binaan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSchools.slice(0, 15).map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs tabular-nums text-slate-600">{s.npsn}</td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{s.namaSekolah}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{s.statusSekolah}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{s.kecamatan}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`text-xs font-medium ${
                          s.statusBinaan === 'Sudah Dibina' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {s.statusBinaan}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-700">{s.assignedPengawasNama || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredSchools.length > 15 && (
              <p className="text-xs text-slate-500 mt-3">
                Menampilkan 15 dari <span className="font-mono tabular-nums">{filteredSchools.length}</span> sekolah. Buka menu Data Sekolah untuk daftar lengkap.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  icon,
  accent,
}: {
  label: string;
  value: number;
  sub?: string;
  icon: React.ReactNode;
  accent?: 'green' | 'amber';
}) {
  const valueColor =
    accent === 'green'
      ? 'text-emerald-800'
      : accent === 'amber'
        ? 'text-amber-800'
        : 'text-slate-900';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-2 mb-3">
        <p className="text-xs font-medium text-slate-500 leading-snug">{label}</p>
        <div className="shrink-0">{icon}</div>
      </div>
      <div>
        <p className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${valueColor}`}>
          {value.toLocaleString('id-ID')}
        </p>
        {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}
