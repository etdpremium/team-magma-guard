/**
 * MapLibre style — base map jalan dari OpenStreetMap (raster).
 tiles.openstreetmap.org tidak menyajikan style.json; tile raster-nya yang hidup,
 jadi kita definisikan style raster Sederhana dan sah di sini.
 */

export const OSM_RASTER_STYLE = {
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
        'raster-saturation': -0.15,
        'raster-contrast': 0.05,
      },
    },
  ],
};

export const MAP_COLORS = {
  danger: '#dc2626',
  ash: '#64748b',
  routeSafe: '#ea580c',
  routeRejected: '#94a3b8',
  routeFallback: '#d97706',
  tea: '#16a34a',
  resident: '#2563eb',
} as const;
