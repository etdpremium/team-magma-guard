# 🚀 Deployment Guide — MAGMA-Guard

## Opsi A: Cloudflare Tunnel (gratis, tanpa server publik)

```bash
# 1. Install & login (sekali)
cloudflared tunnel login

# 2. Buat tunnel bernama
cloudflared tunnel create magma-guard

# 3. Jalankan server lokal (port 3000)
npm run build && DATA_SOURCE=replay node --env-file=.env apps/server/dist/index.js

# 4. Hubungkan tunnel ke server
cloudflared tunnel route dns magma-guard magma-guard.yourdomain.com
cloudflared tunnel run --url http://localhost:3000 magma-guard
```

**Quick tunnel tanpa konfigurasi** (untuk demo cepat):
```bash
cloudflared tunnel --url http://localhost:3000
# → https://<random>.trycloudflare.com
```

## Opsi B: VPS / Docker

```bash
docker compose up -d
# → http://localhost:3000
```

## Mode Data untuk Penilaian Panitia

Set `DATA_SOURCE` di `.env`:

| Nilai | Deskripsi |
|---|---|
| `replay` | Putar ulang snapshot MAGMA nyata (Semeru Level III, VEN 11 Des 2026). Tanpa koneksi API. |
| `live` | Polling langsung MAGMA API setiap 60 detik + rekam snapshot baru. |

Untuk penilaian, `replay` direkomendasikan: demo 100% dapat diandalkan dan
setiap angka yang dilihat juri terverifikasi berasal dari MAGMA (bukan karangan).

> **Catatan keamanan**: MAGMA API kadang memblokir IP yang melakukan request
> terlalu sering (WAF). Mode `replay` membuat demo imun terhadap hal ini,
> sambil tetap menampilkan data resmi. Saat polling `live`, gunakan interval
> ≥ 60 detik (default) dan hindari request paralel berlebih.

## Voice Notes (opsional)

Voice note Bahasa Jawa/Sunda dihasilkan ElevenLabs v4 saat `ELEVENLABS_API_KEY`
terisi. Tanpa key, pesan tetap terkirim berupa teks saja.

## WhatsApp Webhook

Tidak digunakan. Sistem hanya **mengirim** (Cloud API). Status pengiriman
diturunkan dari respons API: `200 + message_id` = terkirim ✓.

## Checklist Submission

- [x] Source code (repo ini)
- [x] Dokumentasi source code (README + komentar kode)
- [x] Video demo
- [x] Aplikasi dapat diakses publik (URL tunnel)
