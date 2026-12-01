import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { AlertCircle, MapPin, MapPinOff } from 'lucide-react';
import { api } from '../services/api';
import type { Complaint } from '../types';
import { StatusTag } from '../components/StatusTag';

interface HotspotMapPageProps {
  refreshSignal: number;
}

export function HotspotMapPage({ refreshSignal }: HotspotMapPageProps) {
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [deptFilter, setDeptFilter] = useState('All');
  const [recurringOnly, setRecurringOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getComplaints({ limit: 1000 });
      setComplaints(res.items);
      setDepartments(res.departments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load geospatial complaint data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const filtered = useMemo(() => {
    return complaints.filter((c) => {
      if (deptFilter !== 'All' && c.department_name !== deptFilter) return false;
      if (recurringOnly && !c.is_recurring) return false;
      return true;
    });
  }, [complaints, deptFilter, recurringOnly]);

  const mappedComplaints = useMemo(
    () =>
      filtered.filter(
        (c) =>
          c.latitude !== null &&
          c.longitude !== null &&
          Number.isFinite(c.latitude) &&
          Number.isFinite(c.longitude)
      ),
    [filtered]
  );

  const unmappedComplaints = useMemo(
    () =>
      filtered.filter(
        (c) =>
          c.latitude === null ||
          c.longitude === null ||
          !Number.isFinite(c.latitude) ||
          !Number.isFinite(c.longitude)
      ),
    [filtered]
  );

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [12.9716, 77.5946],
      zoom: 12,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = layerGroupRef.current;
    if (!map || !layer) return;

    map.invalidateSize();
    layer.clearLayers();
    if (mappedComplaints.length === 0) return;

    const bounds: L.LatLngExpression[] = [];
    for (const c of mappedComplaints) {
      const lat = c.latitude as number;
      const lng = c.longitude as number;
      bounds.push([lat, lng]);

      const color = c.is_recurring ? '#F43F5E' : c.status === 'Resolved' ? '#10B981' : '#3B82F6';
      const marker = L.circleMarker([lat, lng], {
        radius: c.is_recurring ? 7 : 5.5,
        color,
        fillColor: color,
        fillOpacity: 0.72,
        weight: 1.5,
      });

      const esc = (str: string) =>
        str
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');

      marker.bindPopup(
        `<div style="min-width:210px;line-height:1.45;">
          <div style="font-size:11px;color:#93C5FD;font-weight:600;">${esc(c.external_id || `#${c.id}`)} · ${esc(
          c.department_name
        )}</div>
          <div style="font-size:13px;font-weight:600;margin:4px 0;color:#F8FAFC;">${esc(c.title)}</div>
          <div style="font-size:11px;color:#CBD5E1;">${esc(c.ward || c.location_text || '')}</div>
          <div style="font-size:11px;color:#94A3B8;margin-top:4px;">Status: ${esc(c.status)}${
          c.is_recurring ? ' · Recurring Hotspot' : ''
        }</div>
        </div>`
      );
      marker.addTo(layer);
    }

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    }
  }, [mappedComplaints]);

  return (
    <div className="space-y-6 animate-panel-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Geospatial Hotspot Map</h1>
          <p className="mt-1 text-sm text-slate-400">
            Interactive OpenStreetMap plotting complaints with verified coordinates. Missing locations are reported
            separately without fabrication.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter map by department"
            className="rounded-lg border border-slate-700 bg-[#0F192D] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="All">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0F192D] px-3 py-2 text-sm text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recurringOnly}
              onChange={(e) => setRecurringOnly(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-blue-600"
            />
            Recurring hotspots only
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-4 py-3 text-sm text-rose-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadData}
            className="rounded-md bg-rose-600 px-3 py-1 text-xs font-medium text-white hover:bg-rose-500 shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Map Coverage Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
          <div className="text-xs text-slate-400">Complaints Plotted on Map</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-white">{mappedComplaints.length}</div>
          <div className="mt-1 text-xs text-slate-400">Verified latitude & longitude present</div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4">
          <div className="text-xs text-slate-400">Unavailable Coordinates</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-amber-300">{unmappedComplaints.length}</div>
          <div className="mt-1 text-xs text-slate-400">Excluded rather than inventing coordinates</div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0F192D] p-4 flex flex-col justify-between">
          <div className="text-xs text-slate-400">Map Marker Legend</div>
          <div className="mt-2 space-y-1 text-xs text-slate-200">
            <div>Rose marker: Recurring / clustered complaint</div>
            <div>Blue marker: Active non-recurring complaint</div>
            <div>Emerald marker: Resolved complaint</div>
          </div>
        </div>
      </div>

      {/* Leaflet Map */}
      <div className="relative rounded-xl border border-slate-800/90 bg-[#0F192D] overflow-hidden">
        <div ref={mapContainerRef} className="h-[480px] w-full z-0" />
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0F192D]/90 text-sm text-slate-400">
            Loading map coordinates...
          </div>
        )}
        {!loading && mappedComplaints.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#0F192D]/95 p-8 text-center">
            <MapPinOff className="h-10 w-10 text-amber-400" />
            <h2 className="mt-3 text-base font-semibold text-white">Location Coordinates Unavailable</h2>
            <p className="mt-1 max-w-md text-sm text-slate-400">
              None of the currently filtered complaints contain latitude/longitude coordinates. CivicPulse AI does not
              invent synthetic map coordinates.
            </p>
          </div>
        )}
      </div>

      {/* Unavailable Location List */}
      {unmappedComplaints.length > 0 && (
        <section className="rounded-xl border border-slate-800/90 bg-[#0F192D]">
          <div className="px-5 py-4 border-b border-slate-800/80 flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Complaints with Unavailable Coordinates ({unmappedComplaints.length})
              </h2>
              <p className="text-xs text-slate-400">
                These records have no latitude/longitude in the database and are tracked by ward/landmark text instead.
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-800/60 max-h-72 overflow-y-auto">
            {unmappedComplaints.slice(0, 25).map((c) => (
              <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-slate-200 truncate">
                    <span className="font-mono-num text-xs text-slate-400 mr-2">
                      {c.external_id || `#${c.id}`}
                    </span>
                    {c.title}
                  </div>
                  <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                    <MapPin className="h-3 w-3 text-slate-500" />
                    <span>{c.ward || c.location_text || 'Location text unavailable'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c.department_name}</span>
                  </div>
                </div>
                <StatusTag value={c.status} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
