import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet, apiPost } from '../api.js';
import Icon from '../components/Icon.js';

type Mode = 'masuk' | 'daftar';

interface MasukResult {
  ok: boolean;
  token: string;
  name: string;
}
interface DaftarResult {
  ok: boolean;
  token: string;
  volcano: string | null;
  distKm: number | null;
}

const VOICES: Array<['none' | 'jv' | 'su', string]> = [
  ['none', 'Tanpa suara'],
  ['jv', 'Bahasa Jawa'],
  ['su', 'Bahasa Sunda'],
];

export default function Auth() {
  const nav = useNavigate();
  const [mode, setMode] = useState<Mode>('masuk');

  // shared fields
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [voice, setVoice] = useState<'none' | 'jv' | 'su'>('none');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError('Geolokasi tidak didukung browser ini. Isi manual koordinat rumah Anda.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(5));
        setLng(pos.coords.longitude.toFixed(5));
        setError(null);
      },
      () => setError('Gagal mengambil lokasi. Isi manual koordinat rumah Anda.'),
    );
  }

  function enter(token: string) {
    sessionStorage.setItem('mg-token', token);
    nav(`/pantau?t=${token}`);
  }

  async function doMasuk(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<MasukResult>('/api/masuk', { phone });
      if (res.ok) enter(res.token);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk';
      if (msg.includes('404')) {
        setError('Nomor Anda belum terdaftar. Silakan daftar terlebih dahulu.');
        setMode('daftar');
      } else if (msg.includes('400')) {
        setError('Nomor tidak valid. Format: 62xxxxxxxxxxx.');
      } else {
        setError('Layanan sedang sibuk. Coba beberapa saat lagi.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function doDaftar(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<DaftarResult>('/api/daftar', {
        name,
        phone,
        voiceLanguage: voice,
        lat: Number(lat),
        lng: Number(lng),
      });
      if (res.ok) {
        setInfo(
          `Berhasil. Anda terdaftar untuk pengawasan ${res.volcano ?? 'gunung api terdekat'}` +
            (res.distKm !== null ? ` (${res.distKm.toFixed(1)} km).` : '.'),
        );
        enter(res.token);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mendaftar';
      setError(msg.includes('400') ? 'Periksa kembali data Anda. Nomor format 62…, koordinat berupa angka.' : msg);
    } finally {
      setBusy(false);
    }
  }

  const rawPhone = (v: string) => v.replace(/[^0-9]/g, '');

  return (
    <div className="min-h-full bg-slate-100 text-slate-900 flex flex-col">
      <div className="flex-1 grid lg:grid-cols-2">
        {/* Branding side */}
        <div className="hidden lg:flex flex-col justify-between p-12 xl:p-16 bg-white border-r border-slate-200">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-11 h-11 rounded-lg bg-orange-600 text-white">
              <Icon name="volcano" size={24} />
            </span>
            <span className="font-bold text-lg tracking-tight">MAGMA-Guard</span>
          </div>

          <div className="max-w-md">
            <h1 className="text-4xl font-bold leading-[1.1] tracking-tight mb-4 text-slate-900">
              Peringatan dini gunung api di WhatsApp Anda.
            </h1>
            <p className="text-slate-500 leading-relaxed mb-8">
              Daftarkan satu nomor WhatsApp. Saat gunung api meningkat aktivitasnya,
              Anda menerima himbauan dan — bila perlu — rute evakuasi personal yang
              menghindari sektor hujan abu.
            </p>
            <div className="space-y-3.5">
              {[
                ['message', 'Tanpa aplikasi tambahan', 'Cukup WhatsApp dan satu tautan web personal.'],
                ['chart', 'Indikator dari data resmi', 'Level, VEN, VONA, VAR langsung dari MAGMA/PVMBG.'],
                ['wind', 'Rute sadar arah angin', 'Jalur evakuasi dihitung menghindari sektor abu.'],
              ].map(([icon, t, d]) => (
                <div key={t} className="flex items-start gap-3.5">
                  <span className="grid place-items-center w-9 h-9 rounded-lg bg-orange-50 text-orange-600 shrink-0">
                    <Icon name={icon as never} size={18} />
                  </span>
                  <div>
                    <div className="font-semibold text-sm text-slate-800">{t}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{d}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
            <span>MAGMA API HACK 2026</span>
            <span>Tim Swara Bumi</span>
          </div>
        </div>

        {/* Form side */}
        <div className="flex items-center justify-center p-5 py-12 bg-slate-100">
          <div className="w-full max-w-md">
            {/* mobile logo */}
            <div className="flex lg:hidden items-center gap-3 mb-8">
              <span className="grid place-items-center w-10 h-10 rounded-lg bg-orange-600 text-white">
                <Icon name="volcano" size={22} />
              </span>
              <span className="font-bold text-lg tracking-tight text-slate-900">MAGMA-Guard</span>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-7">
              {/* Tabs */}
              <div className="flex p-1 mb-6 rounded-lg bg-slate-100 border border-slate-200">
                {(
                  [
                    ['masuk', 'Masuk'],
                    ['daftar', 'Daftar'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => {
                      setMode(val);
                      setError(null);
                      setInfo(null);
                    }}
                    className={`flex-1 py-2.5 rounded-md text-sm font-semibold transition ${
                      mode === val
                        ? 'bg-white text-orange-700 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm mb-4">
                  <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {info && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm mb-4">
                  <Icon name="check" size={16} className="mt-0.5 shrink-0" />
                  <span>{info}</span>
                </div>
              )}

              {mode === 'masuk' ? (
                <form onSubmit={doMasuk} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                      Nomor WhatsApp
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                        <Icon name="phone" size={17} />
                      </span>
                      <input
                        required
                        type="tel"
                        inputMode="numeric"
                        pattern="^6[0-9]{8,15}$"
                        value={phone}
                        onChange={(e) => setPhone(rawPhone(e.target.value))}
                        className="w-full pl-11 pr-4 py-3 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition font-mono text-slate-900"
                        placeholder="6281234567890"
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1.5">
                      Format internasional tanpa tanda plus.
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-orange-600 hover:bg-orange-500 font-semibold text-white transition disabled:opacity-60"
                  >
                    {busy ? 'Memeriksa…' : 'Masuk'}
                    {!busy && <Icon name="arrow-right" size={18} />}
                  </button>
                  <div className="text-xs text-slate-500 text-center">
                    Belum punya akun?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('daftar');
                        setError(null);
                      }}
                      className="text-orange-600 font-medium hover:underline"
                    >
                      Daftar di sini
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={doDaftar} className="space-y-4">
                  <Field label="Nama lengkap">
                    <input
                      required
                      minLength={2}
                      maxLength={60}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-4 py-3 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition text-slate-900"
                      placeholder="Budi Santoso"
                    />
                  </Field>
                  <Field label="Nomor WhatsApp" hint="Nomor ini akan menerima himbauan dari sistem.">
                    <input
                      required
                      type="tel"
                      inputMode="numeric"
                      pattern="^6[0-9]{8,15}$"
                      value={phone}
                      onChange={(e) => setPhone(rawPhone(e.target.value))}
                      className="w-full px-4 py-3 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition font-mono text-slate-900"
                      placeholder="6281234567890"
                    />
                  </Field>
                  <Field label="Lokasi rumah" hint="Dipakai menghitung rute evakuasi personal.">
                    <div className="flex gap-2">
                      <input
                        required
                        type="number"
                        step="any"
                        value={lat}
                        onChange={(e) => setLat(e.target.value)}
                        className="w-1/2 px-4 py-3 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition font-mono text-sm text-slate-900"
                        placeholder="Lintang"
                      />
                      <input
                        required
                        type="number"
                        step="any"
                        value={lng}
                        onChange={(e) => setLng(e.target.value)}
                        className="w-1/2 px-4 py-3 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition font-mono text-sm text-slate-900"
                        placeholder="Bujur"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={useMyLocation}
                      className="mt-2 inline-flex items-center gap-1.5 text-sm text-orange-600 font-medium hover:underline"
                    >
                      <Icon name="pin" size={15} />
                      Gunakan lokasi saya
                    </button>
                  </Field>
                  <Field label="Bahasa voice note" hint="Pesan suara evakuasi untuk lansia (opsional).">
                    <div className="grid grid-cols-3 gap-2">
                      {VOICES.map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setVoice(val)}
                          className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-medium transition ${
                            voice === val
                              ? 'bg-orange-600 text-white border-orange-600'
                              : 'bg-white text-slate-600 border-slate-300 hover:border-orange-400'
                          }`}
                        >
                          {val !== 'none' && <Icon name="radio" size={13} />}
                          {label}
                        </button>
                      ))}
                    </div>
                  </Field>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-orange-600 hover:bg-orange-500 font-semibold text-white transition disabled:opacity-60"
                  >
                    {busy ? 'Mendaftarkan…' : 'Daftar & masuk'}
                    {!busy && <Icon name="arrow-right" size={18} />}
                  </button>
                </form>
              )}
            </div>

            <div className="mt-5 flex items-center justify-center gap-4 text-xs text-slate-400">
              <span>Warga terdampak adalah pengguna utama aplikasi ini.</span>
            </div>
            <div className="mt-2 text-center text-xs text-slate-400">
              Anda petugas / otoritas?{' '}
              <Link to="/admin" className="text-slate-600 hover:text-slate-900 underline underline-offset-2">
                Masuk Command Center
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">{label}</label>
      {children}
      {hint && <div className="text-[11px] text-slate-500 mt-1.5">{hint}</div>}
    </div>
  );
}
