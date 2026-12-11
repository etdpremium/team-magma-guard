/**
 * LeafletMap — wrapper Leaflet vanilla (raster tiles + HTML markers, tanpa WebGL).
 * Menggantikan MapLibre GL yang membutuhkan WebGL (gagal pada renderer software).
 */
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarker {
  id: string;
  lng: number;
  lat: number;
  color: string;
  label: string;
  icon: string; // huruf/simbol singkat untuk pin
  onClick?: () => void;
}

export interface MapPoly {
  id: string;
  kind: 'polygon' | 'line' | 'circle';
  color: string;
  fillOpacity?: number;
  weight?: number;
  dashArray?: string;
  /** polygon: cincin [lng,lat][]; line: path [lng,lat][]; circle: [.centerLng, centerLat, radiusKm] */
  coords: [number, number][] | [number, number, number];
}

export interface LegendItem {
  color: string;
  label: string;
  shape?: 'dot' | 'square' | 'line';
}

interface LeafletMapProps {
  markers: MapMarker[];
  polys?: MapPoly[];
  legend?: LegendItem[];
  /** bila true, peta menyesuaikan zoom agar semua marker+poligon terlihat */
  fitToContent?: boolean;
  center?: [number, number];
  zoom?: number;
  height?: string;
  className?: string;
  /** scroll-wheel zoom; default AKTIF. Wheel dilumpuhkan propagasinya ke halaman. */
  scrollZoom?: boolean;
}

export default function LeafletMap({
  markers,
  polys = [],
  legend = [],
  fitToContent = false,
  center = [112.4, -7.8],
  zoom = 8,
  height = '60vh',
  className = '',
  scrollZoom = true,
}: LeafletMapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayer = useRef<L.LayerGroup | null>(null);
  const polyLayer = useRef<L.LayerGroup | null>(null);
  const inited = useRef(false);
  /** tanda tangan geometri terakhir yang difit — cegah fit ulang yang mereset zoom pengguna */
  const fittedSig = useRef<string>('');

  // init peta sekali
  useEffect(() => {
    if (!ref.current || inited.current) return;
    inited.current = true;
    const map = L.map(ref.current, {
      center: [center[1], center[0]] as [number, number],
      zoom,
      scrollWheelZoom: scrollZoom,
      zoomControl: true,
      attributionControl: true,
      preferCanvas: false,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
      detectRetina: true,
    }).addTo(map);
    markerLayer.current = L.layerGroup().addTo(map);
    polyLayer.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    // invalidate agar ukuran benar setelah render (terutama di grid/flex), di-debounce
    let rzTimer: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      if (rzTimer) clearTimeout(rzTimer);
      rzTimer = setTimeout(() => mapRef.current?.invalidateSize(), 120);
    });
    if (ref.current) ro.observe(ref.current);
    (map as unknown as { __ro?: ResizeObserver }).__ro = ro;

    return () => {
      const m = map as unknown as { __ro?: ResizeObserver };
      if (rzTimer) clearTimeout(rzTimer);
      m.__ro?.disconnect();
      map.remove();
      mapRef.current = null;
      markerLayer.current = null;
      polyLayer.current = null;
      inited.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // update polys
  useEffect(() => {
    const layer = polyLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const p of polys) {
      const opts: L.PolylineOptions = {
        color: p.color,
        weight: p.weight ?? 2,
        opacity: 0.95,
        fillOpacity: p.fillOpacity ?? 0.15,
        lineJoin: 'round',
        lineCap: 'round',
      };
      if (p.dashArray) (opts as { dashArray?: string }).dashArray = p.dashArray;
      if (p.kind === 'line') {
        L.polyline(p.coords as [number, number][], opts).addTo(layer);
      } else if (p.kind === 'circle') {
        const [lng, lat, rKm] = p.coords as unknown as [number, number, number];
        L.circle([lat, lng] as [number, number], {
          ...opts,
          radius: rKm * 1000,
          fillOpacity: p.fillOpacity ?? 0.12,
        }).addTo(layer);
      } else {
        L.polygon(p.coords as [number, number][], opts).addTo(layer);
      }
    }
    if (fitToContent && polys.length + markers.length > 0) {
      const latlngs: L.LatLngExpression[] = [];
      for (const m of markers) latlngs.push([m.lat, m.lng]);
      for (const p of polys) {
        if (p.kind === 'circle') {
          const [lng, lat, rKm] = p.coords as unknown as [number, number, number];
          latlngs.push([lat, lng]);
          // approx bounding corners of the ring
          const d = (rKm * 1000) / 111320;
          latlngs.push([lat + d, lng], [lat - d, lng]);
        } else {
          for (const [lng, lat] of p.coords as [number, number][]) latlngs.push([lat, lng]);
        }
      }
      // Hanya fit ulang bila tanda tangan geometri berubah — agar zoom pengguna terjaga.
      const sig = latlngs.map((p) => (Array.isArray(p) ? p.join(',') : '')).join('|');
      if (latlngs.length > 1 && sig !== fittedSig.current) {
        fittedSig.current = sig;
        mapRef.current?.fitBounds(L.latLngBounds(latlngs), { padding: [48, 48], maxZoom: 14 });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polys, markers, fitToContent]);

  // update markers
  useEffect(() => {
    const layer = markerLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const m of markers) {
      const html = `
        <div class="mg-pin" style="--pin:${m.color}">
          <div class="mg-pin-badge">${m.icon}</div>
          <div class="mg-pin-label">${m.label}</div>
        </div>`;
      const icon = L.divIcon({
        html,
        className: 'mg-pin-wrap',
        iconSize: [0, 0],
        iconAnchor: [18, 42],
      });
      const mk = L.marker([m.lat, m.lng], { icon }).addTo(layer);
      if (m.onClick) mk.on('click', () => m.onClick?.());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers]);

  return (
    <div className={`relative ${className}`}>
      <div ref={ref} style={{ width: '100%', height }} className="bg-slate-200" />
      {legend.length > 0 && (
        <div className="absolute z-[500] bottom-3 left-3 pointer-events-none">
          <div className="px-3 py-2.5 rounded-lg bg-white/95 border border-slate-300 shadow-md text-[11px] text-slate-700 space-y-1.5">
            <div className="font-bold text-slate-500 uppercase tracking-wider text-[9px] mb-1">Legenda</div>
            {legend.map((it) => (
              <div key={it.label} className="flex items-center gap-2">
                {it.shape === 'line' ? (
                  <span className="w-5 h-1 rounded-full" style={{ backgroundColor: it.color }} />
                ) : (
                  <span
                    className={`w-3 h-3 ${it.shape === 'square' ? 'rounded-sm' : 'rounded-full'}`}
                    style={{ backgroundColor: it.color }}
                  />
                )}
                {it.label}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
