import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().min(2, 'Nama minimal 2 karakter').max(60),
  phone: z
    .string()
    .regex(/^6[0-9]{8,15}$/, 'Gunakan format 62xxxxxxxxxxx tanpa tanda +'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  voiceLanguage: z.enum(['jv', 'su', 'none']).default('jv')  // UI hanya 'jv'/'su'; 'none' untuk data lama,
});
export type RegisterInput = z.infer<typeof registerSchema>;

// ---------- admin CRUD (Kelola Data di Command Center) ----------
export const adminResidentSchema = registerSchema;

export const adminResidentUpdateSchema = z.object({
  name: z.string().min(2, 'Nama minimal 2 karakter').max(60).optional(),
  phone: z.string().regex(/^6[0-9]{8,15}$/, 'Gunakan format 62xxxxxxxxxxx tanpa tanda +').optional(),
  voiceLanguage: z.enum(['jv', 'su', 'none']).optional(),
  volcanoCode: z.string().min(1).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export const adminTeaSchema = z.object({
  name: z.string().min(2, 'Nama posko minimal 2 karakter').max(80),
  volcanoCode: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  capacity: z.number().int().min(0).max(1_000_000).default(500),
  pic: z.string().max(120).optional(),
  picPhone: z.string().max(40).optional(),
});

export const adminTeaUpdateSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  volcanoCode: z.string().min(1).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  capacity: z.number().int().min(0).max(1_000_000).optional(),
  pic: z.string().max(120).optional(),
  picPhone: z.string().max(40).optional(),
});

export const simulateSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('level'),
    volcanoCode: z.string().min(1),
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  }),
  z.object({
    kind: z.literal('eruption'),
    volcanoCode: z.string().min(1),
    windBearing: z.number().min(0).max(360).optional(),
  }),
  z.object({
    kind: z.literal('wind'),
    volcanoCode: z.string().min(1),
    bearing: z.number().min(0).max(360),
  }),
  z.object({
    kind: z.literal('decay'),
    volcanoCode: z.string().min(1),
  }),
]);
export type SimulateInput = z.infer<typeof simulateSchema>;

export const adminLoginSchema = z.object({
  password: z.string().min(1),
});

/** A representative volcanic danger zone parsed from a MAGMA recommendation. */
export interface ParsedRecommendation {
  radiusKm: number | null;
  sectors: { dir: string; reachKm: number }[];
  rivers: string[];
  source: 'regex' | 'llm' | 'default';
}

/** Conservative fallback radius per activity level (km) — curated from PVMBG practice. */
export const DEFAULT_RADIUS_BY_LEVEL: Record<number, number> = {
  1: 1.5,
  2: 3,
  3: 5,
  4: 7,
};

/** Indonesian azimuth lookup: 16-wind compass → bearing degrees. */
export const DIRECTION_TO_BEARING: Record<string, number> = {
  utara: 0,
  'timur laut': 45,
  timur: 90,
  tenggara: 135,
  selatan: 180,
  'barat daya': 225,
  barat: 270,
  'barat laut': 315,
  'utara-timur laut': 22.5,
  'timur-timur laut': 67.5,
  'timur-tenggara': 112.5,
  'selatan-tenggara': 157.5,
  'selatan-barat daya': 202.5,
  'barat-barat daya': 247.5,
  'barat-barat laut': 292.5,
  'utara-barat laut': 337.5,
};
