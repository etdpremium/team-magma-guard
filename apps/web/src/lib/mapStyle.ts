/**
 * OpenStreetMap raster style — versi gelap dengan saturasi rendah.
 * Dipakai di Command Center agar overlay hazard terlihat jelas,
 * sama seperti basemap gelap pada dashboard ArcGIS/Esri.
 */

export const OSM_DARK_STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: 'raster' as const,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-base',
      type: 'raster' as const,
      source: 'osm',
      paint: {
        'raster-saturation': -0.9,
        'raster-contrast': 0.15,
        'raster-brightness': 0.62,
      },
    },
  ],
};

/** Basemap terang untuk halaman warga (kontras terang, tetap redup agar overlay menonjol). */
export const OSM_LIGHT_STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: 'raster' as const,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-base',
      type: 'raster' as const,
      source: 'osm',
      paint: {
        'raster-saturation': -0.45,
        'raster-contrast': 0.05,
        'raster-brightness': 1.02,
      },
    },
  ],
};

export const MAP_COLORS = {
  danger: '#dc2626',
  ash: '#8b93a7',
  routeSafe: '#f59e0b',
  routeRejected: '#94a3b8',
  routeFallback: '#d97706',
  tea: '#10b981',
  resident: '#38bdf8',
} as const;

/**
 * Warna semantik tahap: NORMAL hijau, SIAGA amber, EVAKUASI merah.
 * Merah SEPENUHNYA dicadangkan untuk EVAKUASI — termasuk zona bahaya di peta,
 * supaya warga tidak melihat warna merah saat status baru Siaga.
 */
export const STAGE_COLORS: Record<'NORMAL' | 'SIAGA' | 'EVAKUASI', string> = {
  NORMAL: '#10b981',
  SIAGA: '#f59e0b',
  EVAKUASI: '#dc2626',
};

export const stageColor = (stage: string): string =>
  STAGE_COLORS[stage as keyof typeof STAGE_COLORS] ?? MAP_COLORS.danger;
