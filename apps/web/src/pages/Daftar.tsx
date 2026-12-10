import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiPost } from '../api.js';
import Icon from '../components/Icon.js';

interface DaftarResult {
  ok: boolean;
  token: string;
  volcano: string | null;
  distKm: number | null;
}

export default function Daftar() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [voice, setVoice] = useState<'none' | 'jv' | 'su'>('none');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [result, setResult] = useState<DaftarResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError('Geolokasi tidak didukung browser ini.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(5));
        setLng(pos.coords.longitude.toFixed(5));
        setError(null);
      },
      () => setError('Gagal mengambil lokasi. Isi manual atau pilih lokasi demo.'),
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<DaftarResult>('/api/daftar', {
        name,
        phone,
        voiceLanguage: voice,
        lat: Number(lat),
        lng: Number(lng),
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftar');
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="min-h-full grid place-items-center bg-slate-50 p-5">
        <div className="max-w-lg w-full bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
          <span className="grid place-items-center w-12 h-12 mb-4 rounded-xl bg-emerald-50 text-emerald-600">
            <Icon name="check" size={26} />
          </span>
          <h1 className="text-2xl font-bold mb-2 text-slate-900">Berhasil terdaftar</h1>
          <p className="text-slate-600 mb-6">
            Halo <strong>{name}</strong>, Anda terdaftar untuk pengawasan{' '}
            <strong>{result.volcano ?? 'gunung api terdekat'}</strong>
            {result.distKm !== null ? ` (${result.distKm.toFixed(1)} km)` : ''}.
          </p>
          <div className="bg-magma-50 border border-magma-200 rounded-xl p-4 mb-6">
            <div className="text-xs text-magma-700 font-semibold mb-1">LINK PRIBADI ANDA</div>
            <div className="font-mono text-sm break-all text-magma-900">
              {window.location.origin}/pantau?t={result.token}
            </div>
          </div>
          <Link
            to={`/pantau?t=${result.token}`}
            className="block text-center px-6 py-3 rounded-xl bg-magma-600 text-white font-semibold hover:bg-magma-500 transition"
          >
            Buka halaman pantauan saya →
          </Link>
          <Link to="/" className="block text-center mt-3 text-slate-500 text-sm">
            Kembali ke beranda
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-slate-50">
      <div className="mx-auto max-w-lg p-5 pt-12">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-slate-500 text-sm mb-6 hover:text-slate-700"
        >
          <Icon name="arrow-right" size={15} className="rotate-180" />
          Beranda
        </Link>
        <h1 className="text-3xl font-bold text-slate-900 mb-2">Daftar Pengawasan Warga</h1>
        <p className="text-slate-600 mb-8">
          Daftarkan nomor WhatsApp Anda untuk menerima himbauan peringatan dini dan
          tautan evakuasi personal. Gratis, tanpa aplikasi.
        </p>
        <form onSubmit={submit} className="bg-white rounded-2xl shadow-xl p-6 space-y-5">
          <Field label="Nama lengkap">
            <input
              required
              minLength={2}
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-magma-500 outline-none"
              placeholder="Budi Santoso"
            />
          </Field>
          <Field label="Nomor WhatsApp (format 62…)" hint="Contoh: 6281234567890">
            <input
              required
              pattern="^6[0-9]{8,15}$"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-magma-500 outline-none font-mono"
              placeholder="6281234567890"
            />
          </Field>
          <Field label="Lokasi rumah (koordinat)">
            <div className="flex gap-2">
              <input
                required
                type="number"
                step="any"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-1/2 px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-magma-500 outline-none"
                placeholder="Lintang (lat)"
              />
              <input
                required
                type="number"
                step="any"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="w-1/2 px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-magma-500 outline-none"
                placeholder="Bujur (lng)"
              />
            </div>
            <button
              type="button"
              onClick={useMyLocation}
              className="mt-2 inline-flex items-center gap-1.5 text-sm text-magma-600 font-medium hover:underline"
            >
              <Icon name="pin" size={15} />
              Gunakan lokasi saya
            </button>
          </Field>
          <Field label="Bahasa voice note" hint="Pesan suara evakuasi (opsional, untuk lansia)">
            <div className="flex gap-2">
              {([
                ['none', 'Tidak perlu'],
                ['jv', 'Bahasa Jawa'],
                ['su', 'Bahasa Sunda'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setVoice(val)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition ${
                    voice === val
                      ? 'bg-magma-600 text-white border-magma-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-magma-400'
                  }`}
                >
                  {val !== 'none' && <Icon name="radio" size={14} />}
                  {label}
                </button>
              ))}
            </div>
          </Field>
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full px-6 py-3 rounded-xl bg-magma-600 text-white font-semibold hover:bg-magma-500 transition disabled:opacity-60"
          >
            {busy ? 'Mendaftarkan…' : 'Daftar sekarang'}
          </button>
        </form>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-semibold text-slate-700 mb-1">{label}</label>
      {hint && <div className="text-xs text-slate-400 mb-2">{hint}</div>}
      {children}
    </div>
  );
}
