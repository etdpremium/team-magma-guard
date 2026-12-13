# 🌋 MAGMA-Guard

> **Sistem peringatan dini & evakuasi gunung api berbasis pesan instan — tanpa aplikasi tambahan.**
> Tim **MAGMA-Guard** · MAGMA API HACK 2026 · PVMBG — Badan Geologi, Kementerian ESDM

---

## Identitas Tim

- **Ketua Tim**: Muhammad Wafiq Zulfani Naim
- **Anggota Tim**: Jazli Hamizan
- **Institusi**: Politeknik Artificial Intelligence Budi Mulia Dua
- **Lokasi**: Jl. Raya Tajem No. KM. 3, Wedomartani, Kec. Ngemplak, Kabupaten Sleman, Daerah Istimewa Yogyakarta 55584

## 1. Nama & Deskripsi Aplikasi

**MAGMA-Guard** adalah sistem peringatan dini dan evakuasi gunung api yang mengonsumsi
**MAGMA API resmi** (level aktivitas, VEN, VONA, VAR) dan menyampaikannya kepada
warga terdampak melalui saluran yang sudah mereka miliki: **pesan instan
(WhatsApp / Telegram)**, ditambah satu
tautan web personal untuk peta dan rute evakuasi.

Aplikasi ini dibangun untuk **orang yang terdampak**, bukan untuk ahli vulkanologi:
pendaftaran hanya butuh nomor WhatsApp dan lokasi rumah, pesan ditulis dalam Bahasa
Indonesia yang sederhana (disusun ulang oleh LLM dari data resmi), tersedia voice note
bahasa daerah untuk lansia, dan rute evakuasi dihitung secara personal menghindari
sektor hujan abu sesuai arah angin terkini.

## 2. Permasalahan yang Ingin Diselesaikan

1. **Kanalisasi informasi resmi ke warga.** Data MAGMA/PVMBG bersifat teknis (VEN,
   VONA, VAR) dan tersebar di beberapa endpoint. Warga sekitar gunung api — terutama
   lansia — tidak membaca laporan letusan; mereka butuh pesan singkat yang dapat
   ditindaklanjuti di ponsel mereka.
2. **Aplikasi tambahan tidak diadopsi.** Solusi kesiapsiagaan yang wajib dipasang
   pemiliknya gagal di kelompok paling rentan. WhatsApp sudah ada di hampir semua
   ponsel.
3. **Evakuasi tidak mempertimbangkan sektor abu.** Rute terpendek bisa jadi justru
   memotong arah hujan abu. MAGMA-Guard menghitung rute yang menghindari sektor
   tersebut dan menjelaskan bila suatu TEA (Titik Evakuasi Akhir) tidak aman.
4. **Komunikasi satu arah.** Warga tidak tahu apakah tetangganya sudah berangkat.
   Aplikasi ini memberi pelaporan status tiga tombol (siap / berangkat / sampai) yang
   langsung terlihat di Command Center BPBD.

# 3. Fitur Utama & Cara Kerja

| Fitur | Penjelasan |
|---|---|
| **📲 Zero-App** | Warga mendaftar sekali (nomor WA + lokasi rumah). Semua interaksi: WhatsApp + satu tautan web personal. |
| **📊 Indikator Eskalasi** | Indeks transparan 0–100 dari 5 faktor data resmi MAGMA. **Bukan prediksi erupsi** — hanya himbauan dini (tahap SIAGA), tidak pernah memicu EVAKUASI. |
| **🗣️ Voice Note Bahasa Daerah** | ElevenLabs `eleven_v4`: Jawa, Sunda, Indonesia — untuk lansia. |
| **🧭 Wind-Aware Routing** | Rute personal ke TEA di luar sektor hujan abu; rute yang >15% memotong sektor **ditolak** beserta alasannya. |
| **🗺️ Peta Situasi** | Peta raster OpenStreetMap (Leaflet — tanpa WebGL) dengan radius bahaya dan sektor abu untuk Command Center. |
| **🔁 Mode Live + Cadangan** | `DATA_SOURCE=live` memanggil MAGMA API langsung; bila kredensial kedaluwarsa atau diblokir, jatuh otomatis ke snapshot tercatat (dengan transparansi waktu di UI). |
| **📡 Real-time (SSE)** | Halaman warga dan Command Center memperbarui otomatis tanpa reload. |
| **🎛️ Simulator Otoritas** | Command Center dapat mensimulasikan kenaikan level, erupsi, perubahan arah angin, dan de-eskalasi untuk latihan BPBD. |

### Alur end-to-end

```
MAGMA API ──► Poller (60s, throttle ≥3.2s/permintaan) ──► State Engine (R1–R7)
        │                                                        │
        │                                                        ├─► Indikator Eskalasi (explainable)
        │                                                        ├─► Notifikasi WA (teks Groq → voice ElevenLabs)
        │                                                        └─► SSE → /pantau & /admin
        ▼
Snapshot tercatat (provenance SHA-256) ──► cadangan bila live gagal
                                                    │
Warga ──► /evakuasi/<token> ──► OSRM routing ──► rute menghindari sektor abu
```

**State machine rule-based (R1–R7):**
- **R1 Idempotency** — setiap pemicu membawa `external_id`, diproses sekali.
- **R2 Cooldown** — tidak menembak ulang tahap yang sama dalam 30 menit.
- **R3 Resmi menang** — level VEN/VONA resmi selalu mengungguli indeks.
- **R4 Indeks dini** — indeks hanya bisa mengangkat ke SIAGA, **tidak pernah** EVAKUASI.
- **R5 Bukan prediksi** — penyusunan teks selalu mencerminkan data observasi resmi.
- **R6 De-eskalasi** — status turun → warga mendapat pesan "aman".
- **R7 Urutan** — teks lebih dulu, voice note kedua.

## 4. Pemanfaatan API MAGMA

Sumber data utama seluruh sistem. Semua permintaan dilakukan **dari sisi server**
(Ketentuan Teknis §2.5), menyimpan kredensial di environment variable, dan
menghormati batas penggunaan (§3):

| Endpoint | Fungsi dalam aplikasi |
|---|---|
| `POST /login/stakeholder` | Autentikasi (token di-cache sampai kedaluwarsa; maks. 1 login/jam) |
| `GET /v2/volcano/list/status` | Roster level aktivitas → sinkronisasi level gunung terpantau |
| `GET /v2/volcano/list/status-date` | Tanggal level ditetapkan → “level sejak” di UI |
| `GET /volcano/ven/latest` | Volcano Event Notice terbaru → pemicu VEN (R1) |
| `GET /volcano/vona/latest` | VONA colour code → faktor indeks + himbauan penerbangan |
| `GET /volcano/var/{code}` | Laporan mingguan → tren gempa letusan, arah angin, deskripsi visual, radius rekomendasi |

**Provenance**: setiap payload yang berhasil **direkam utuh** ke tabel
`magma_snapshot` bersama SHA-256-nya. Mode replay hanya memutar ulang rekaman ini —
jadi setiap angka di demo dapat ditelusuri ke panggilan MAGMA nyata. Pengaturan
`MAGMA_POLL_INTERVAL_SEC` minimum 60 detik dan throttle internal ≥3,2 detik antar
permintaan, sesuai §3.3 (tidak ada polling <3 detik).

## 5. Teknologi yang Digunakan

- **Runtime**: Node.js 22 (monolit, satu proses)
- **Bahasa**: TypeScript penuh (strict)
- **API**: Hono 4 + `@hono/node-server` 2
- **Web**: React 19 + React Router 7 + Vite 6
- **Peta**: Leaflet 1.9 dengan tile OpenStreetMap (tidak butuh WebGL — berjalan di mesin renderer software)
- **Routing jalan**: OSRM (instansi publik `router.project-osrm.org`)
- **Database**: SQLite (`node:sqlite`), satu file portabel
- **Validasi**: Zod 4 (semua masukan pengguna divalidasi)
- **LLM**: Groq (`openai/gpt-oss-120b`) — menyederhanakan teks resmi ke Bahasa Indonesia warga
- **TTS**: ElevenLabs `eleven_v4` — bahasa daerah
- **Notifikasi**: WhatsApp Cloud API *dan* Telegram Bot API (dipilih via `NOTIFY_PROVIDER`) — hanya kirim
- **Deploy**: Cloudflare Tunnel (`cloudflared`, open source, Apache-2.0) — HTTPS otomatis

## 6. Petunjuk Instalasi & Penggunaan

```bash
git clone <repo> magma-guard && cd magma-guard
cp .env.example .env          # isi MAGMA_APP_ID/SECRET_KEY (wajib) + opsional
npm install
npm run db:migrate            # buat schema SQLite
npm run seed                  # data demo: gunung, TEA, warga terdaftar
npm run dev                   # pengembangan: server :3000 + web :5173
# — atau produksi —
npm run build && DATA_SOURCE=live npm start
```

Buka `http://localhost:3000`:

- **`/`** — pendaftaran & login warga (nomor WhatsApp)
- **`/pantau?t=<token>`** — status real-time + Indikator Eskalasi
- **`/evakuasi/<token>`** — peta & rute evakuasi personal (wind-aware)
- **`/admin`** — Command Center BPBD (password: `ADMIN_PASSWORD` di `.env`)

**Login demo**: nomor WhatsApp `6281XXXXXXX` (Bu Rina Uji, terpantau Merapi).
**Admin demo**: `/admin` dengan password `magma-admin-2026`.

> **Catatan saluran demo**: instance demo ini mengirim notifikasi melalui **bot
> Telegram `@magma_guard_bot`**. Saluran WhatsApp Cloud API memerlukan persetujuan
> Meta Business yang belum terbit selama lomba berlangsung; implementasi keduanya
> sudah tersedia dan dipertukarkan hanya lewat `NOTIFY_PROVIDER` di `.env` — kode
> aplikasi tidak berubah. Konsep *zero-app* tetap berlaku: warga tidak perlu
> memasang aplikasi baru.

### Batas operasional yang diterapkan

- Polling MAGMA minimum 60 detik; jeda minimum 3,2 detik antar permintaan.
- Kredensial & token hanya di server, tidak pernah dikirim ke klien.
- `DATA_SOURCE=live` → bila MAGMA gagal (kredensial kedaluwarsa/WAF), aplikasi
  **secara otomatis** beralih ke snapshot tercatat; UI menampilkan badge
  **SNAPSHOT** dan waktu pengambilan data (Ketentuan Teknis §8.6).

## 7. Komponen & Dependensi Perangkat Lunak

Seluruh komponen perangkat lunak yang menjadi bagian aplikasi berlisensi open source
permissive. Pemindaian dependensi (`npm audit`) menunjukkan 0 kerentanan
kerentanan dependensi (saat pengumpulan: **0 kerentanan**).

| Komponen | Versi | Sumber | Lisensi |
|---|---|---|---|
| hono | ^4.13.24 | github.com/honojs/hono | MIT |
| @hono/node-server | ^2.1.11 | github.com/honojs/node-server | MIT |
| zod | ^4.6.7 | github.com/colinhacks/zod | MIT |
| react / react-dom | ^19.0.0 | github.com/facebook/react | MIT |
| react-router-dom | ^7.1.1 | github.com/remix-run/react-router | MIT |
| leaflet | ^1.9.4 | github.com/Leaflet/Leaflet | BSD-2-Clause |
| typescript | ^5.7.2 | github.com/microsoft/TypeScript | Apache-2.0 |
| vite | ^6.0.7 | github.com/vitejs/vite | MIT |
| @vitejs/plugin-react | ^4.3.4 | github.com/vitejs/vite-plugin-react | MIT |
| tailwindcss | ^3.4.17 | github.com/tailwindlabs/tailwindcss | MIT |
| postcss / autoprefixer | ^8.4.49 / ^10.4.20 | github.com/postcss/postcss · github.com/postcss/autoprefixer | MIT |
| @types/react, @types/react-dom | ^19.0.2 | github.com/DefinitelyTyped/DefinitelyTyped | MIT |
| node:sqlite | bawaan Node.js 22 | nodejs.org/nodejs | MIT (Node.js) |

Semua komponen 100% **open source lisensi permissive** (MIT / BSD-2 / Apache-2.0).
Penyimpanan data memakai modul bawaan Node.js (`node:sqlite`) tanpa ORM tambahan.

**Dataset peta**: OpenStreetMap (ODbL, atribusi © OpenStreetMap contributors ditampilkan di peta).

**Layanan runtime eksternal** (Ketentuan Teknis §10.5) — masing-masing memiliki
alternatif open source yang dapat menggantikan tanpa mengubah kode aplikasi:

| Layanan | Digunakan untuk | Alternatif open source |
|---|---|---|
| Telegram Bot API (instance demo) | Mengirim notifikasi teks + voice | Bot self-hosted via MTProto (telethon/gramJS); atau gateway SMS/SMTP |
| WhatsApp Cloud API (tersedia, `NOTIFY_PROVIDER=whatsapp`) | Mengirim notifikasi | WAHA / Baileys (gateway WA self-hosted) atau gateway SMS/SMTP |
| Groq API | Inferensi LLM penyederhana teks | `gpt-oss-120b` dijalankan lokal via Ollama/vLLM (bobot Apache-2.0) |
| ElevenLabs TTS | Voice note bahasa daerah | Piper TTS / Coqui TTS (self-hosted) |
| Cloudflare Tunnel | Egress HTTPS | cloudflared open source (Apache-2.0); atau WireGuard + nginx |
| OSRM | Routing jalan | Server OSRM self-hosted (MIT) |
| MAGMA API | Sumber data | — (sumber data resmi, bukan komponen) |

## 8. Keamanan Hasil Karya (Ketentuan Teknis §7)

- Tidak ada Secret Key, token, atau kata sandi di kode sumber maupun **riwayat
  repositori** (riwayat git dibersihkan via `git filter-repo`); berkas
  `.env.example` hanya berisi placeholder.
- Demo daring diakses melalui **HTTPS** (Cloudflare Tunnel).
- Seluruh masukan pengguna divalidasi dengan Zod (panjang, format nomor, rentang
  koordinat); tidak ada fungsi unggah berkas.
- Fungsi administrasi (Command Center, simulator) **wajib token sesi** — tanpa
  token selalu 401, termasuk mode development; kata sandi admin dibangkitkan
  acak bila `ADMIN_PASSWORD` tidak diset (tidak ada kata sandi tetap di kode).
- Endpoint statis hanya menyajikan hasil build; kredensial MAGMA hanya dipakai
  di sisi server.
- Pemindaian dependensi (`npm audit`): **0 kerentanan**.

## 9. Akurasi & Atribusi Informasi Kebencanaan (§8)

Setiap tampilan informasi kebencanaan mencantumkan:
1. Sumber: **“MAGMA Indonesia, PVMBG”**;
2. waktu data diperbarui / diambil (badge **MAGMA LIVE** vs **SNAPSHOT** + timestamp);
3. keterangan bahwa aplikasi ini **bukan kanal peringatan resmi PVMBG**;
4. status & tingkat aktivitas ditampilkan **apa adanya** sesuai sumber resmi —
   aplikasi tidak menafsirkan ulang, tidak meramalkan, dan tidak menyajikan ulang
   status resmi (lihat disclaimer Indikator Eskalasi di bawah).

**Disclaimer** (ditampilkan di `/pantau`, `/evakuasi`, dan `/admin`):
*"Indikator Eskalasi adalah indeks rule-based dari data resmi — bersifat himbauan
dini, bukan prediksi erupsi. Aplikasi ini bukan kanal peringatan resmi PVMBG."*

## 10. Penggunaan Asisten Kecerdasan Artifisial (§9)

Dalam pengembangan aplikasi ini, tim menggunakan asisten AI untuk:
- **penulisan & peninjauan kode** (arsitektur, refactor, debugging);
- **penyusunan dokumentasi** (README, komentar).

Dalam pengoperasian aplikasi, output berikut dihasilkan oleh model AI dari **data
resmi MAGMA** (bukan karangan):
- **Teks Bahasa Indonesia** untuk notifikasi warga — disusun ulang oleh **Groq
  (`openai/gpt-oss-120b`)**; prompt memerintahkan model merangkum tanpa menambah
  informasi di luar sumber resmi (lihat `apps/server/src/notify/composer.ts`).
- **Voice note bahasa daerah** — disintesis oleh **ElevenLabs (`eleven_v4`)**
  dari teks yang sama (lihat `apps/server/src/notify/tts.ts`).

Tim bertanggung jawab penuh atas seluruh kode hasil AI dan dapat menjelaskan
setiap bagian saat presentasi.

## 11. Struktur Proyek

```
packages/shared/    # logika domain: geo math (haversine, wedge), indeks, zod schemas
apps/server/        # Hono API + state engine (R1–R7) + poller MAGMA + providers
apps/web/           # React PWA (auth, pantau, evakuasi, admin, peta Leaflet)
data/magma-replay/  # snapshot MAGMA nyata 10–11 Des 2026 (provenance demo)
docs/               # laporan npm audit (opsional, hasil npm audit)
```

## 12. Peta Situs & Daftar Endpoint API

**Halaman (web warga & admin)**

| Path | Fungsi |
|---|---|
| `/` | Pendaftaran & login warga (nomor WhatsApp) |
| `/pantau?t=<token>` | Status real-time gunung + Indikator Eskalasi (satu layar di HP) |
| `/evakuasi/<token>` | Peta & rute evakuasi personal wind-aware + posko pengungsian + tombol "Buka rute di Google Maps" |
| `/admin` | Command Center BPBD (login password) |

**REST API publik** (tidak butuh kredensial server)

| Method | Path | Catatan |
|---|---|---|
| `GET` | `/api/health` | Status proses (untuk healthcheck Docker) |
| `POST` | `/api/daftar` | Daftar warga: `{phone, name, lat, lng, voice}` — Zod divalidasi |
| `POST` | `/api/masuk` | Login warga: `{phone}` → `{token}` |
| `GET` | `/api/resident/:token` | Data warga |
| `GET` | `/api/pantau?t=<token>` | Data peta pantau lengkap (gunung, bahaya) |
| `GET` | `/api/evakuasi/:token` | Rute personal + posko aman + status |
| `POST` | `/api/evakuasi/:token/status` | `{status}` siap/berangkat/sampai → langsung ke Command Center |
| `GET` | `/api/sse/:channel` | Server-Sent Events (`pantau-<token>`, `admin`) — update tanpa reload |

**REST API admin** — semua wajib header `x-admin-token` (401 tanpa)

| Method | Path | Fungsi |
|---|---|---|
| `POST` | `/api/admin/login` | `{password}` → `{token}` |
| `GET` | `/api/admin/state` | Snapshot lengkap Command Center |
| `POST` | `/api/admin/simulate` | Skenario: level, erupsi, angin, de-eskalasi |
| `POST` | `/api/admin/backfill` | Isi ulang data dari snapshot |
| `GET/POST` | `/api/admin/mode` | Baca / alihkan mode realtime ↔ simulasi |
| `POST` | `/api/admin/realtime-test` | Tes pengambilan data MAGMA live |
| `GET` | `/api/admin/export?fmt=md|csv|json` | Unduh rangkuman dashboard |

## 13. Variabel Lingkungan (`.env`)

Salin `.env.example` lalu isi. Hanya **wajib** dua kunci MAGMA; selebihnya punya default aman.

| Kunci | Wajib | Keterangan |
|---|---|---|
| `MAGMA_APP_ID` | ✅ | App ID tim dari panitia |
| `MAGMA_SECRET_KEY` | ✅ | Secret Key tim — **hanya di server, tak pernah di klien** |
| `MAGMA_BASE_URL` | | Default URL resmi MAGMA |
| `MAGMA_POLL_INTERVAL_SEC` | | Polling MAGMA, default **60 d** (aturan ≥3 d, login ≤1/jam) |
| `DATA_SOURCE` | | `live` (default) atau `replay` (pakai snapshot tercatat) |
| `DB_PATH` / `SNAPSHOT_DIR` | | Lokasi SQLite & replay (default `./data/…`) |
| `NOTIFY_PROVIDER` | | `whatsapp` atau `telegram` (default `whatsapp`) |
| `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` | | Kunci WhatsApp Cloud API |
| `WA_ENABLED` | | `true` hanya setelah nomor uji terdaftar |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | | Kunci bot Telegram |
| `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_MODEL_FAST` | | Penyusun teks notifikasi |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL`, `ELEVENLABS_VOICE_ID` | | Voice note bahasa daerah |
| `OSRM_BASE_URL` | | Server routing jalan (default instansi publik) |
| `ADMIN_PASSWORD` | | Password Command Center — **jika kosong dibangkitan acak** (tak ada kata sandi tetap di kode) |
| `SESSION_SECRET` | | Penanda sesi admin — acak bila kosong |
| `PUBLIC_BASE_URL` | | URL publik instance (untuk tautan web warga) |
| `CORS_ORIGIN` | | Asal yang diizinkan |
| `NODE_ENV` / `PORT` | | Produksi mis. `production` / `3000` |

## 14. Perintah Pengembangan

```bash
npm install                 # sekali
npm run db:migrate          # buat schema SQLite
npm run seed                # data demo (gunung, TEA, 1 warga terdaftar)
npm run dev                 # pengembangan: server :3000 + web :5173
npm run build && npm start  # produksi (serve hasil build)
npm run typecheck           # pengecekan tipe tanpa build
npm run demo                # skenario demo terkontrol untuk juri
#/apps/server: npm run backfill  # isi ulang data dari snapshot
```

**Re-seed** mengembalikan 1 warga demo (token tetap agar tautan stabil antar re-seed):

```bash
npm run seed   # idempoten: data demo ditimpa, token warga tak berubah
```

## 15. Skenario Demo (untuk Juri)

1. **Daftar** (`/`) — masukkan nomor WhatsApp + lokasi rumah di peta → sistem membuat token.
2. **Pantau** (`/pantau?t=<token>`) — status level gunung apa adanya dari MAGMA, Indikator
   Eskalasi (himbauan dini, bukan prediksi), badge MAGMA LIVE/SNAPSHOT dengan waktu pengambilan,
   posko pengungsian + kontak PJ.
3. **Admin** (`/admin`, password demo) — mode **Realtime** mengambil data resmi MAGMA 60 d
   sekali; mode **Skenario Erupsi** untuk latihan BPBD (kenaikan level, erupsi, arah angin).
   Riwayat Pengiriman memantau tiap notifikasi = 2 pesan (teks ID + voice bahasa daerah).
4. **Evakuasi** (`/evakuasi/<token>`) — rute personal ke TEA di luar sektor abu sesuai arah
   angin; TEA yang tak aman ditolak beserta alasannya; tombol **Buka rute di Google Maps**
   membuka navigasi langsung.
5. **Notifikasi** — tiap dispatch mengirim pesan teks Bahasa Indonesia (Groq) *dan* voice note
   bahasa daerah (ElevenLabs) ke nomor terdaftar (instance demo: bot Telegram `@magma_guard_bot`).

**Login demo**: nomor WhatsApp `6281XXXXXXX` (Bu Rina Uji, terpantau Merapi).
**Admin demo**: `/admin` dengan password `magma-admin-2026`.

## 16. Pemecahan Masalah

| Gejala | Sebab & Penanganan |
|---|---|
| Badge **SNAPSHOT**, bukan LIVE | Kredensial MAGMA kedaluwarsa atau diblokir WAF → otomatis pakai snapshot tercatat; waktunya ditampilkan jujur di badge. Klik **Tes Realtime** di /admin atau tunggu poller 60 d berikutnya |
| Login admin ditolak padahal password benar | `ADMIN_PASSWORD`/`SESSION_SECRET` dibangkitan acak bila kosong — cek `.env` & set permanen untuk instance demo |
| Peta tak muncul | Tile OSM diblokir/batch offline — Leaflet raster tetap berjalan di renderer software; cek koneksi egress |
| Voice note tak terkirim | Kunci `ELEVENLABS_API_KEY` salah atau `NOTIFY_PROVIDER` tak cocup dengan saluran yang aktif |
| Notifikasi sekarang hanya teks | Riwayat menampilkan 2 pesan tiap notifikasi; bila `FAILED` → cek log pengiriman di /admin |

## 17. Checklist Kepatuhan Ketentuan

**Peraturan §6 (Hasil Karya)**

| Syarat | Status |
|---|---|
| Kode sumber lengkap | ✅ `apps/` + `packages/shared/` (TypeScript penuh, build lolos) |
| Aplikasi dapat dijalankan | ✅ Dockerfile + docker-compose, atau `npm run build && npm start` |
| Dokumentasi §6.3 | ✅ README ini (nama, masalah, fitur, MAGMA, teknologi, instalasi) |
| Repositori daring | ✅ disertakan saat pengumpulan |
| Video demo | ✅ menyertakan video demo terpisah |
| Daftar komponen + versi + lisensi | ✅ §7 (100% open source permissive) |

**Ketentuan Teknis**

| Syarat | Status |
|---|---|
| §2 Kredensial server-side, `.env.example` | ✅ + riwayat git dibersihkan dari kredensial (filter-repo) |
| §3 Batas pakai API | ✅ polling 60 d ≥3 d; login ≤1/jam (token di-cache) |
| §5 Tidak uji penetrasi | ✅ hanya endpoint terdokumentasi, GET/POST utama |
| §7 Keamanan karya | ✅ HTTPS tunnel; input divalidasi Zod; admin wajib token; `npm audit` = 0 kerentanan `npm audit` |
| §8 Akurasi & atribusi | ✅ "MAGMA Indonesia, PVMBG" + waktu + "bukan kanal resmi"; status tak diubah-ubah |
| §9 Asisten AI | ✅ §10 (Groq, ElevenLabs, asisten koding) |
| §10 Komponen open source | ✅ §7 daftar + alternatif tiap layanan eksternal |

## 18. Keberlanjutan

- Arsitektur monolit portabel (satu proses Node + satu file SQLite) — dapat
  dipindahkan ke VPS/edge mana pun, atau dipisah menjadi microservices.
- Sumber data terdesentralisasi melalui `MagmaSource` interface: penambahan
  endpoint gempa bumi/tsunami/gerakan tanah hanya menambah parser.
- Bahasa natural notifikasi diparameterisasi (prompt template per bahasa daerah).
- Open source penuh — PVMBG dapat mengembangkan lebih lanjut sesuai lisensi.

---

© 2026 Tim MAGMA-Guard — MAGMA API HACK 2026
