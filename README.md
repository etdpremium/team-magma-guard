# 🌋 MAGMA-Guard

> Sistem peringatan dini & evakuasi gunung api berbasis WhatsApp — **tanpa aplikasi tambahan**.
> Tim **Swara Bumi** · MAGMA API HACK 2026 · Badan Geologi / PVMBG

MAGMA-Guard mengonsumsi **100% data resmi MAGMA API** (level aktivitas, VEN, VONA, VAR),
mengubahnya menjadi peringatan WhatsApp yang dapat dipahami warga, dan — saat erupsi
terverifikasi — memberi setiap warga **rute evakuasi pribadi yang menghindari sebaran abu**.

---

## ✨ Fitur Utama

| Fitur | Penjelasan |
|---|---|
| **📲 Zero-App** | Warga cukup mendaftar sekali (nomor WA + lokasi). Semua interaksi berjalan lewat WhatsApp + tautan web. |
| **📊 Indikator Eskalasi** | Indeks transparan (0–100) dari 5 faktor data resmi. **Bukan prediksi erupsi** — hanya memajukan tahap SIAGA. |
| **🗣️ Voice Note Bahasa Daerah** | ElevenLabs v4: Jawa (`jv`), Sunda (`su`), Indonesia (`id`) — untuk lansia. |
| **🧭 Wind-Aware Routing** | Rute personal memilih TEA di luar sektor hujan abu; rute yang >15% memotong sektor **ditolak** dengan alasan terlihat. |
| **🔁 Replay + Simulator** | Demo tetap berjalan tanpa API aktif. Data nyata terekam sebagai snapshot (provenance). |
| **📡 SSE Real-time** | `/pantau` & `/admin` memperbarui otomatis saat engine memproses. |

## 🏗️ Arsitektur

```
MAGMA API ──► Poller (60s) ──► State Engine (FSM: NORMAL→SIAGA→EVAKUASI)
                                       │
                    ┌──────────────────┼──────────────────┐
                    ▼                  ▼                  ▼
            Indikator Skor      Event Idempotent    WA Cloud API
            (explainable)       (R1..R7)            (text + voice)
                                        │
                                        ▼
                          /evakuasi/<token>  ←→  OSRM routing engine
                          peta MapLibre + OSM  ←  sektor abu (wind-aware)
```

**State machine** (R1–R7):
- **R1 Idempotency** — setiap pemicu membawa `external_id`, diproses sekali.
- **R2 Cooldown** — tidak menembak ulang stage yang sama dalam 30 menit.
- **R3 Resmi menang** — level VEN/VONA resmi selalu mengungguli indeks.
- **R4 Indeks dini** — indeks hanya bisa naikkan ke SIAGA, **tidak pernah** EVAKUASI.
- **R5 Bukan prediksi** — wording selalu mencerminkan data observasi resmi.
- **R6 De-eskalasi** — status turun → warga dapat pesan "aman".
- **R7 Urutan** — teks lebih dulu, voice note kedua.

## 🛠️ Tech Stack

- **Full-stack TypeScript**: Hono (API) + React 19 (PWA) + Vite
- **Database**: SQLite (Node) — portabel, satu file
- **Peta**: MapLibre GL + OpenStreetMap (diizinkan panitia)
- **Routing jalan**: OSRM
- **LLM**: Groq (`openai/gpt-oss-120b`) — composer teks Bahasa Indonesia
- **TTS**: ElevenLabs `eleven_v4` — bahasa daerah
- **WhatsApp**: Meta Cloud API (hanya kirim, tanpa webhook)

## 🚀 Menjalankan

```bash
cp .env.example .env          # isi kredensial
npm install
npm run db:migrate            # buat schema
npm run seed                  # data demo (3 gunung, 8 TEA, 11 warga)
npm run dev                   # server :3000 + web :5173
```

Backend siap produksi: `npm run build && npm start`.

### Mode Data

| `DATA_SOURCE` | Perilaku |
|---|---|
| `live` | Polling MAGMA API asli setiap 60 detik + rekam snapshot |
| `replay` | Memutar snapshot terekam / dataset seed — tanpa网络 |

### Link Demo

- `/` — beranda
- `/daftar` — pendaftaran warga
- `/pantau` — status real-time + indeks + checklist
- `/evakuasi/demo01token` — rute evakuasi personal (wind-aware)
- `/admin` — command center + simulator (password: `ADMIN_PASSWORD`)

## 📁 Struktur

```
packages/shared/    # logika domain: geo math, indeks, zod schemas
apps/server/        # Hono API + state engine + poller + providers
apps/web/           # React PWA (pantau/evakuasi/admin/peta)
data/magma-replay/  # snapshot MAGMA nyata (provenance demo)
```

## 📜 Sumber Data

Semua data kebencanaan dari **MAGMA API resmi** Badan Geologi:
`https://vsi.esdm.go.id/data/api/v2/volcano/{list/status,ven,vona,var}`.
Data demo direkam dari MAGMA pada 10–11 Desember 2026
(Semeru Level III, VEN 11 Des 01:28 WIB).

## ⚠️ Disclaimer

MAGMA-Guard **bukan sistem prediksi erupsi**. Indikator Eskalasi adalah
sintesis transparan data observasi resmi yang hanya memicu himbauan
kewaspadaan (SIAGA). Keputusan evakuasi selalu merujuk pada data resmi PVMBG.

© 2026 Tim Swara Bumi — MAGMA API HACK 2026
