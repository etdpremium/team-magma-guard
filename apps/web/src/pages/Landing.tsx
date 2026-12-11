import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { apiGet, type VolcanoView } from '../api.js';
import Icon from '../components/Icon.js';
import { StagePill } from '../components/charts.js';
interface PantauLite {
  volcanoes: VolcanoView[];
}

export default function Landing() {
  const [volcanoes, setVolcanoes] = useState<VolcanoView[]>([]);
  const [dataSource, setDataSource] = useState<string>('...');

  useEffect(() => {
    apiGet<PantauLite>('/api/pantau')
      .then((d) => {
        setVolcanoes(d.volcanoes);
        setDataSource('terhubung');
      })
      .catch(() => setDataSource('tidak terjangkau'));
  }, []);

  const siagaCount = volcanoes.filter((v) => v.stage !== 'NORMAL').length;
  const maxIndex = Math.max(1, ...volcanoes.map((v) => v.indexScore));

  return (
    <div className="min-h-full bg-slate-950 text-white">
      <div className="mx-auto max-w-6xl px-5 py-14 md:py-20">
        {/* Header */}
        <header className="flex items-center justify-between mb-14 md:mb-20">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-magma-600 text-white">
              <Icon name="volcano" size={22} />
            </span>
            <span className="font-bold text-lg tracking-tight">MAGMA-Guard</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-md bg-white/5 border border-white/10 text-slate-300">
              MAGMA API HACK 2026
            </span>
            <span className="hidden sm:inline px-3 py-1.5 rounded-md bg-white/5 border border-white/10 text-slate-300">
              Tim Swara Bumi
            </span>
          </div>
        </header>

        {/* Hero */}
        <section className="grid md:grid-cols-5 gap-10 items-center mb-16 md:mb-24">
          <div className="md:col-span-3">
            <h1 className="text-4xl md:text-6xl font-bold leading-[1.08] tracking-tight mb-5">
              Peringatan dini gunung api
              <span className="block text-magma-500">langsung di WhatsApp.</span>
            </h1>
            <p className="text-lg text-slate-400 max-w-xl mb-8 leading-relaxed">
              Sistem himbauan dan evakuasi berbasis data resmi MAGMA/PVMBG.
              Warga tidak perlu menginstal aplikasi apa pun — cukup WhatsApp dan
              satu tautan web personal.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/daftar"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-magma-600 hover:bg-magma-500 transition font-semibold"
              >
                <Icon name="users" size={18} />
                Daftar sebagai warga
              </Link>
              <Link
                to="/masuk"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-white/5 hover:bg-white/10 transition font-semibold border border-white/15"
              >
                <Icon name="arrow-right" size={18} />
                Masuk
              </Link>
              <Link
                to="/admin"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-white/5 hover:bg-white/10 transition font-semibold border border-white/15"
              >
                <Icon name="shield" size={18} />
                Command Center
              </Link>
            </div>
            <div className="mt-6 flex items-center gap-2 text-xs text-slate-500">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
              Sumber data MAGMA {dataSource}
            </div>
          </div>

          {/* Live status panel */}
          <div className="md:col-span-2 rounded-2xl bg-white/5 border border-white/10 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
                Status terpantau
              </h2>
              <Icon name="activity" size={16} className="text-slate-500" />
            </div>
            <div className="space-y-2.5">
              {volcanoes.length === 0 && (
                <div className="text-slate-500 text-sm py-6 text-center">Memuat data…</div>
              )}
              {volcanoes.map((v) => (
                <Link
                  key={v.code}
                  to="/pantau"
                  className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white/[0.03] border border-white/5 hover:bg-white/[0.07] hover:border-white/15 transition"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{v.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {v.levelLabel} · Indikator {v.indexScore}/100
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="hidden sm:block w-16 h-1 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-magma-500"
                        style={{ width: `${(v.indexScore / maxIndex) * 100}%` }}
                      />
                    </div>
                    <StagePill stage={v.stage} />
                  </div>
                </Link>
              ))}
            </div>
            {siagaCount > 0 && (
              <div className="mt-4 pt-4 border-t border-white/10 flex items-start gap-2 text-xs text-amber-300/90">
                <Icon name="alert" size={15} className="mt-0.5 shrink-0" />
                <span>
                  {siagaCount} gunung api dalam tahap SIAGA. Warga terdaftar menerima himbauan via WhatsApp.
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Features */}
        <section className="mb-16 md:mb-24">
          <h2 className="text-2xl font-bold mb-2">Cara kerjanya</h2>
          <p className="text-slate-500 mb-8 text-sm">Empat lapisan, semuanya dari data resmi MAGMA.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <FeatureCard
              icon="message"
              title="1. Zero-App"
              desc="Warga mendaftar sekali, lalu menerima peringatan teks dan voice note melalui WhatsApp."
            />
            <FeatureCard
              icon="chart"
              title="2. Indikator Eskalasi"
              desc="Indeks 100% explainable dari Level, VEN, VONA, dan VAR resmi. Bukan prediksi."
            />
            <FeatureCard
              icon="wind"
              title="3. Routing sadar angin"
              desc="Rute personal menghindari sektor potensi hujan abu sesuai arah angin terkini."
            />
            <FeatureCard
              icon="radio"
              title="4. Voice note daerah"
              desc="Pesan suara Bahasa Jawa dan Sunda untuk lansia, dibuat ElevenLabs v4."
            />
          </div>
        </section>

        {/* Tech stack */}
        <section className="rounded-2xl bg-white/[0.03] border border-white/10 p-6 md:p-8">
          <h2 className="text-lg font-bold mb-4">Dasbor dan peran</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div>
              <div className="flex items-center gap-2 font-semibold mb-2">
                <Icon name="users" size={16} className="text-magma-500" />
                Warga
              </div>
              <p className="text-slate-400 leading-relaxed">
                Daftar via halaman web, dapat token personal. Pantau status di{' '}
                <code className="text-slate-300 bg-white/10 px-1.5 py-0.5 rounded text-xs">/pantau?t=token</code> dan
                rute evakuasi di{' '}
                <code className="text-slate-300 bg-white/10 px-1.5 py-0.5 rounded text-xs">/evakuasi/token</code>.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 font-semibold mb-2">
                <Icon name="shield" size={16} className="text-magma-500" />
                Admin / Command Center
              </div>
              <p className="text-slate-400 leading-relaxed">
                Login berpassword di{' '}
                <code className="text-slate-300 bg-white/10 px-1.5 py-0.5 rounded text-xs">/admin</code>.
                Lihat peta situasi, delivery log, dan jalankan simulator skenario.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 font-semibold mb-2">
                <Icon name="globe" size={16} className="text-magma-500" />
                Mode data
              </div>
              <p className="text-slate-400 leading-relaxed">
                <span className="text-slate-300">Live</span> mempolling MAGMA setiap 60 detik;{' '}
                <span className="text-slate-300">Replay</span> memutar snapshot resmi 10–11 Des 2026.
              </p>
            </div>
          </div>
        </section>

        <footer className="mt-14 pt-6 border-t border-white/10 text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
          <span>Data: MAGMA API Badan Geologi</span>
          <span>Peta dasar: OpenStreetMap</span>
          <span>Teks: Groq gpt-oss-120b</span>
          <span>Suara: ElevenLabs v4</span>
        </footer>
      </div>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  desc,
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  title: string;
  desc: string;
}) {
  return (
    <div className="p-5 rounded-xl bg-white/[0.03] border border-white/10 hover:border-white/20 hover:bg-white/[0.05] transition">
      <span className="grid place-items-center w-10 h-10 rounded-lg bg-magma-600/15 text-magma-400 mb-4">
        <Icon name={icon} size={20} />
      </span>
      <div className="font-semibold mb-1.5">{title}</div>
      <div className="text-sm text-slate-400 leading-relaxed">{desc}</div>
    </div>
  );
}
