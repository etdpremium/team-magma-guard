import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiPost } from '../api.js';
import Icon from '../components/Icon.js';

interface MasukResult {
  ok: boolean;
  token: string;
  name: string;
}

export default function Masuk() {
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<MasukResult>('/api/masuk', { phone });
      if (res.ok) {
        sessionStorage.setItem('mg-token', res.token);
        nav(`/pantau?t=${res.token}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk';
      setError(msg.includes('404') ? 'Nomor Anda belum terdaftar. Silakan daftar terlebih dahulu.' : msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-full grid place-items-center bg-slate-950 text-white px-5 py-12">
      <div className="w-full max-w-md">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-slate-500 text-sm mb-8 hover:text-slate-300"
        >
          <Icon name="arrow-right" size={15} className="rotate-180" />
          Beranda
        </Link>

        <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-8">
          <span className="grid place-items-center w-12 h-12 mb-5 rounded-xl bg-magma-600/20 text-magma-400">
            <Icon name="users" size={26} />
          </span>
          <h1 className="text-2xl font-bold mb-1.5">Masuk sebagai warga</h1>
          <p className="text-sm text-slate-400 mb-6 leading-relaxed">
            Gunakan nomor WhatsApp yang Anda daftarkan. Setelah masuk, Anda dapat memantau status
            gunung api dan membuka rute evakuasi personal.
          </p>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Nomor WhatsApp
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500">
                  <Icon name="phone" size={17} />
                </span>
                <input
                  required
                  type="tel"
                  inputMode="numeric"
                  pattern="^6[0-9]{8,15}$"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full pl-11 pr-4 py-3 rounded-lg bg-white/5 border border-white/15 outline-none focus:border-magma-500 transition font-mono"
                  placeholder="6281234567890"
                />
              </div>
              <div className="text-[11px] text-slate-500 mt-1.5">
                Format internasional tanpa tanda plus. Contoh: 6281234567890
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
                <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-magma-600 hover:bg-magma-500 font-semibold transition disabled:opacity-60"
            >
              {busy ? 'Memeriksa…' : 'Masuk'}
              {!busy && <Icon name="arrow-right" size={18} />}
            </button>
          </form>

          <div className="mt-5 pt-5 border-t border-white/10 text-center text-sm text-slate-500">
            Belum terdaftar?{' '}
            <Link to="/daftar" className="text-magma-400 font-medium hover:underline">
              Daftar di sini
            </Link>
          </div>
        </div>

        <div className="mt-4 text-center text-xs text-slate-600">
          Otoritas?{' '}
          <Link to="/admin" className="hover:text-slate-400 underline underline-offset-2">
            Command Center
          </Link>
        </div>
      </div>
    </div>
  );
}
