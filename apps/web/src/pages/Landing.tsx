import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { apiGet, type VolcanoView } from '../api.js';

export default function Landing() {
  const [volcanoes, setVolcanoes] = useState<VolcanoView[]>([]);
  const [dataSource, setDataSource] = useState<string>('?');

  useEffect(() => {
    apiGet<PantauLite>('/api/pantau')
      .then((d) => {
        setVolcanoes(d.volcanoes);
        setDataSource('live');
      })
      .catch(() => setDataSource('unreachable'));
  }, []);

  const siagaCount = volcanoes.filter((v) => v.stage !== 'NORMAL').length;

  return (
    <div className="min-h-full bg-gradient-to-b from-slate-900 via-slate-800 to-magma-900 text-white">
      <div className="mx-auto max-w-5xl px-5 py-16 md:py-24">
        <div className="flex items-center gap-3 mb-3">
          <span className="text-4xl">🌋</span>
          <span className="px-3 py-1 rounded-full bg-magma-600/30 border border-magma-500/50 text-magma-200 text-xs font-semibold tracking-wider uppercase">
            MAGMA API HACK 2026 · Tim Swara Bumi
          </span>
        </div>
        <h1 className="text-4xl md:text-6xl font-bold leading-tight mb-4">
          MAGMA-Guard
        </h1>
        <p className="text-lg md:text-2xl text-slate-300 max-w-2xl mb-8">
          Sistem peringatan dini &amp; evakuasi gunung api berbasis WhatsApp —
          <strong className="text-white"> tanpa aplikasi tambahan</strong>. Diberdayakan
          oleh data resmi <strong className="text-white">MAGMA/PVMBG</strong>.
        </p>

        <div className="flex flex-wrap gap-3 mb-12">
          <Link
            to="/daftar"
            className="px-6 py-3 rounded-xl bg-magma-600 hover:bg-magma-500 transition font-semibold shadow-lg shadow-magma-900/50"
          >
            Daftar sebagai warga →
          </Link>
          <Link
            to="/admin"
            className="px-6 py-3 rounded-xl bg-white/10 hover:bg-white/20 transition font-semibold border border-white/20"
          >
            Command Center (Admin)
          </Link>
          <Link
            to="/pantau"
            className="px-6 py-3 rounded-xl bg-white/5 hover:bg-white/10 transition font-semibold border border-white/10"
          >
            Pantau status
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-12">
          <FeatureCard
            icon="📲"
            title="Zero-App"
            desc="Cukup WhatsApp + tautan web. Tidak ada aplikasi yang harus diinstal oleh warga."
          />
          <FeatureCard
            icon="🧭"
            title="Wind-Aware Routing"
            desc="Rute evakuasi personal yang menghindari sektor hujan abu sesuai arah angin."
          />
          <FeatureCard
            icon="🗣️"
            title="Voice Note Daerah"
            desc="Pesan suara Bahasa Jawa &amp; Sunda via ElevenLabs v4 untuk lansia."
          />
          <FeatureCard
            icon="📊"
            title="Indikator Eskalasi"
            desc="Indeks transparan &amp; explainable dari data resmi — bukan prediksi."
          />
          <FeatureCard
            icon="🔗"
            title="Data Resmi 100%"
            desc="Level, VEN, VONA, VAR langsung dari MAGMA API Badan Geologi."
          />
          <FeatureCard
            icon="🔁"
            title="Replay + Simulator"
            desc="Demo tetap berjalan walau API sedang tak terjangkau."
          />
        </div>

        <h2 className="text-2xl font-bold mb-4">Status gunung api terpantau</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {volcanoes.length === 0 && (
            <div className="text-slate-400">Memuat data dari MAGMA…</div>
          )}
          {volcanoes.map((v) => (
            <Link
              key={v.code}
              to="/pantau"
              className="block p-4 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 transition"
            >
              <div className="flex items-center justify-between">
                <div className="font-semibold text-lg">{v.name}</div>
                <StageBadge stage={v.stage} />
              </div>
              <div className="text-sm text-slate-400 mt-1">
                {v.levelLabel} · Indikator {v.indexScore}/100
              </div>
            </Link>
          ))}
        </div>

        {siagaCount > 0 && (
          <div className="mt-6 p-4 rounded-xl bg-orange-950/50 border border-orange-700/50 text-orange-200 text-sm">
            ⚠️ {siagaCount} gunung api sedang dalam tahap SIAGA. Warga terdaftar akan menerima himbauan via WhatsApp.
          </div>
        )}

        <div className="mt-16 text-xs text-slate-500">
          Sumber data: MAGMA API ({dataSource === 'live' ? 'terhubung' : dataSource}) ·
          Peta dasar: OpenStreetMap · Suara: ElevenLabs v4 · Teks: Groq
        </div>
      </div>
    </div>
  );
}

interface PantauLite {
  volcanoes: VolcanoView[];
}

function FeatureCard({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="p-5 rounded-xl bg-white/5 border border-white/10">
      <div className="text-2xl mb-2">{icon}</div>
      <div className="font-semibold mb-1">{title}</div>
      <div className="text-sm text-slate-400" dangerouslySetInnerHTML={{ __html: desc }} />
    </div>
  );
}

function StageBadge({ stage }: { stage: 'NORMAL' | 'SIAGA' | 'EVAKUASI' }) {
  const styles: Record<string, string> = {
    NORMAL: 'bg-green-900/60 text-green-300 border-green-700',
    SIAGA: 'bg-orange-900/60 text-orange-300 border-orange-700',
    EVAKUASI: 'bg-red-900/60 text-red-300 border-red-700 animate-pulse',
  };
  return (
    <span className={`px-3 py-1 rounded-full border text-xs font-bold ${styles[stage]}`}>
      {stage}
    </span>
  );
}
