import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapPin, AlertCircle, Layers } from 'lucide-react';
import {
  KECAMATAN_LUMAJANG,
  LUMAJANG_CENTER,
  type Pengawas,
  type Sekolah,
  type UserProfile,
} from '../types';

interface PetaPageProps {
  profile: UserProfile;
  schools: Sekolah[];
  pengawasList: Pengawas[];
}

export function PetaPage({ profile, schools, pengawasList }: PetaPageProps) {
  const isAdmin = profile.role === 'super_admin';
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [filterKec, setFilterKec] = useState('');
  const [filterPengawas, setFilterPengawas] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const filtered = useMemo(() => {
    return schools.filter((s) => {
      if (filterKec && s.kecamatan !== filterKec) return false;
      if (filterPengawas && s.assignedPengawasId !== filterPengawas) return false;
      if (filterStatus && s.statusSekolah !== filterStatus) return false;
      return true;
    });
  }, [schools, filterKec, filterPengawas, filterStatus]);

  const withCoords = useMemo(
    () =>
      filtered.filter(
        (s) =>
          s.hasCoordinates &&
          typeof s.latitude === 'number' &&
          typeof s.longitude === 'number' &&
          Number.isFinite(s.latitude) &&
          Number.isFinite(s.longitude),
      ),
    [filtered],
  );

  const withoutCoords = useMemo(
    () => filtered.filter((s) => !s.hasCoordinates || s.latitude === null || s.longitude === null),
    [filtered],
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: LUMAJANG_CENTER,
      zoom: 11,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Update markers safely using DOM nodes (no HTML injection of untrusted strings)
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const bounds: L.LatLngExpression[] = [];

    withCoords.forEach((s) => {
      const lat = s.latitude as number;
      const lng = s.longitude as number;
      bounds.push([lat, lng]);

      const color =
        s.statusBinaan === 'Belum Dibina'
          ? '#d97706'
          : s.statusSekolah === 'Negeri'
            ? '#0c2340'
            : '#2563eb';

      const marker = L.circleMarker([lat, lng], {
        radius: 8,
        fillColor: color,
        color: '#ffffff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.92,
      });

      const popupEl = document.createElement('div');
      popupEl.style.padding = '12px 14px';
      popupEl.style.fontFamily = 'Plus Jakarta Sans, sans-serif';

      const title = document.createElement('div');
      title.textContent = s.namaSekolah;
      title.style.fontWeight = '700';
      title.style.fontSize = '13px';
      title.style.color = '#0f172a';
      title.style.marginBottom = '4px';

      const meta = document.createElement('div');
      meta.textContent = `NPSN ${s.npsn} · ${s.statusSekolah}`;
      meta.style.fontSize = '11px';
      meta.style.color = '#64748b';
      meta.style.marginBottom = '8px';

      const rows: [string, string][] = [
        ['Kecamatan', s.kecamatan],
        ['Pengawas Binaan', s.assignedPengawasNama || 'Belum Dibina'],
        ['Kepala Sekolah', s.namaKepalaSekolah || '-'],
        ['Peserta Didik', String(s.jumlahSiswa || 0)],
      ];

      popupEl.appendChild(title);
      popupEl.appendChild(meta);

      rows.forEach(([k, v]) => {
        const line = document.createElement('div');
        line.style.display = 'flex';
        line.style.justifyContent = 'space-between';
        line.style.gap = '12px';
        line.style.fontSize = '11px';
        line.style.padding = '2px 0';

        const keyEl = document.createElement('span');
        keyEl.textContent = k;
        keyEl.style.color = '#64748b';

        const valEl = document.createElement('span');
        valEl.textContent = v;
        valEl.style.color = '#0f172a';
        valEl.style.fontWeight = '600';
        valEl.style.textAlign = 'right';

        line.appendChild(keyEl);
        line.appendChild(valEl);
        popupEl.appendChild(line);
      });

      marker.bindPopup(popupEl);
      marker.addTo(layer);
    });

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40], maxZoom: 14 });
    } else {
      map.setView(LUMAJANG_CENTER, 11);
    }
  }, [withCoords]);

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Layers className="w-4 h-4 text-slate-500" />
          <select
            value={filterKec}
            onChange={(e) => setFilterKec(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="">Semua Kecamatan</option>
            {KECAMATAN_LUMAJANG.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          {isAdmin && (
            <select
              value={filterPengawas}
              onChange={(e) => setFilterPengawas(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="">Semua Pengawas</option>
              {pengawasList.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
            </select>
          )}
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="">Negeri & Swasta</option>
            <option value="Negeri">Negeri</option>
            <option value="Swasta">Swasta</option>
          </select>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-navy-900" /> Negeri
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> Swasta
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600" /> Belum Dibina
          </span>
        </div>
      </div>

      {/* Map Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-navy-900" />
            Peta Sebaran Sekolah SMP Kabupaten Lumajang
          </span>
          <span className="text-slate-500 tabular-nums">
            {withCoords.length} titik koordinat valid ditampilkan
          </span>
        </div>
        <div ref={mapContainerRef} className="w-full h-[480px] z-0" />
      </div>

      {/* Transparent list of schools without coordinates */}
      {withoutCoords.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-start gap-2.5 mb-3">
            <AlertCircle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {withoutCoords.length} Sekolah Belum Memiliki Koordinat Lokasi
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Demi keakuratan data, sistem tidak membuat koordinat fiktif. Lengkapi Latitude & Longitude melalui menu Data Sekolah agar titik lokasi tampil di peta.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700 pt-2 border-t border-slate-100">
            {withoutCoords.slice(0, 24).map((s) => (
              <span key={s.id}>
                {s.namaSekolah} ({s.kecamatan})
              </span>
            ))}
            {withoutCoords.length > 24 && (
              <span className="text-slate-400">dan {withoutCoords.length - 24} lainnya…</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
