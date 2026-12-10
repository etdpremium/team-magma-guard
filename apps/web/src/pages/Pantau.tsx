import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost, sseUrl, type PantauData, type VolcanoView } from '../api.js';

export default function Pantau() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const [data, setData] = useState<PantauData | null>(null);
  const [updated, setUpdated] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      apiGet<PantauData>(`/api/pantau${token ? `?t=${encodeURIComponent(token)}` : ''}`)
        .then((d) => {
          if (!cancelled) {
            setData(d);
            setUpdated(new Date().toLocaleTimeString('id-ID'));
          }
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [token]);

  // SSE: refresh the moment the engine fires.
  useEffect(() => {
    const es = new EventSource(sseUrl('engine'));
    es.onmessage = () => setTick((t) => t + 1);
    return () => es.close();
  }, []);

  // reload data when an engine event arrives
  useEffect(() => {
    if (tick === 0) return;
    apiGet<PantauData>(`/api/pantau${token ? `?t=${encodeURIComponent(token)}` : ''}`)
      .then(setData)
      .catch(() => {});
  }, [tick, token]);

  if (!data) {
    return (
      <div className="min-h-full flex items-center justify-center text-slate-500">
        Memuat data pantauan…
      </div>
    );
  }

  const anySiaga = data.volcanoes.some((v) => v.stage !== 'NORMAL');

  return (
    <div className="min-h-full bg-slate-50">
      <div className="mx-auto max-w-3xl p-5 pt-8">
        <Link to="/" className="text-slate-500 text-sm mb-4 inline-block">← Beranda</Link>

        {data.resident && (
          <div className="bg-white rounded-2xl shadow p-5 mb-6">
            <div className="text-sm text-slate-500">Anda terdaftar sebagai</div>
            <div className="text-xl font-bold text-slate-900">{data.resident.name}</div>
            <div className="text-sm text-slate-500">
              Bahasa voice note: {voiceLabel(data.resident.voice_language)}
            </div>
          </div>
        )}

        {!anySiaga && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-6 mb-6">
            <div className="text-2xl mb-1">✅</div>
            <div className="font-semibold text-green-900">Semua gunung api terpantau dalam tahap NORMAL</div>
            <div className="text-sm text-green-700">Belum ada himbauan yang aktif. Halaman ini akan diperbarui otomatis.</div>
          </div>
        )}

        {data.volcanoes.map((v) => (
          <VolcanoCard key={v.code} v={v} resident={data.resident} checklist={data.checklist} token={token} />
        ))}

        <div className="mt-8 text-xs text-slate-400">
          Diperbarui {updated ?? '—'} · Sumber: MAGMA API resmi · Indikator Eskalasi bersifat himbauan dini, bukan prediksi erupsi.
        </div>
      </div>
    </div>
  );
}

function VolcanoCard({
  v,
  resident,
  checklist,
  token,
}: {
  v: VolcanoView;
  resident: PantauData['resident'];
  checklist: PantauData['checklist'];
  token: string;
}) {
  const active = v.stage !== 'NORMAL';
  return (
    <div
      className={`rounded-2xl shadow p-6 mb-5 transition fade-in ${
        v.stage === 'EVAKUASI'
          ? 'bg-red-50 border-2 border-red-400'
          : v.stage === 'SIAGA'
            ? 'bg-orange-50 border-2 border-orange-300'
            : 'bg-white border border-slate-200'
      }`}
    >
      <div className="flex items-start justify-between mb-2">
        <div>
          <div className="text-2xl font-bold text-slate-900">{v.name}</div>
          <div className="text-sm text-slate-600">{v.levelLabel}</div>
        </div>
        <span
          className={`px-4 py-1.5 rounded-full text-sm font-bold ${
            v.stage === 'EVAKUASI'
              ? 'bg-red-600 text-white animate-pulse'
              : v.stage === 'SIAGA'
                ? 'bg-orange-500 text-white'
                : 'bg-green-600 text-white'
          }`}
        >
          {v.stage}
        </span>
      </div>

      {active && (
        <>
          <div className="bg-white/70 rounded-xl p-4 my-4 border border-orange-200">
            <div className="flex items-baseline justify-between mb-2">
              <div className="font-semibold text-slate-800">Indikator Eskalasi</div>
              <div className="text-2xl font-bold text-magma-700">{v.indexScore}<span className="text-sm text-slate-400">/100</span></div>
            </div>
            <div className="space-y-2">
              {v.indexFactors.map((f) => (
                <div key={f.key}>
                  <div className="flex justify-between text-xs text-slate-600 mb-0.5">
                    <span>{f.label}</span>
                    <span>＋{f.contribution.toFixed(0)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-magma-500"
                      style={{ width: `${Math.min(100, f.contribution / f.weight)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {v.wind && (
            <div className="text-sm text-slate-700 mb-2">
              🧭 Arah angin: <strong>{compass(v.wind.bearingDeg)}</strong> — sektor potensi hujan abu ke arah tersebut.
            </div>
          )}
          {v.danger && v.danger.sectors.length > 0 && (
            <div className="text-sm text-slate-700 mb-2">
              ⚠️ Sumber MAGMA (VAR/Rekomendasi): hindari sektor{' '}
              <strong>{v.danger.sectors.map((s) => `${s.dir} (${s.reachKm} km)`).join(', ')}</strong>.
            </div>
          )}

          {v.stage === 'SIAGA' && (
            <div className="bg-white/70 rounded-xl p-4 my-4 border border-slate-200">
              <div className="font-semibold text-slate-800 mb-2">Kenapa belum evakuasi?</div>
              <ul className="text-sm text-slate-600 space-y-1 list-disc pl-5">
                <li>Status resmi MAGMA belum mencapai Level IV (Awas).</li>
                <li>Belum ada Volcano Event Notice (VEN) erupsi baru untuk gunung ini.</li>
                <li>Indikator Eskalasi hanya memicu tahap SIAGA — keputusan evakuasi tetap dari otoritas resmi.</li>
              </ul>
            </div>
          )}

          {v.stage === 'SIAGA' && resident && checklist.length > 0 && (
            <div className="bg-white/70 rounded-xl p-4 my-4 border border-slate-200">
              <div className="font-semibold text-slate-800 mb-2">Checklist kesiapan Anda</div>
              <div className="space-y-1.5">
                {checklist.map((it) => (
                  <label key={it.item} className="flex items-center gap-3 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      defaultChecked={it.checked === 1}
                      onChange={async (e) => {
                        await apiPost(
                          `/api/pantau/checklist${token ? `?t=${encodeURIComponent(token)}` : ''}`,
                          { item: it.item, checked: e.target.checked },
                        ).catch(() => {});
                      }}
                      className="w-5 h-5 rounded border-slate-300 text-magma-600 focus:ring-magma-500"
                    />
                    {it.item}
                  </label>
                ))}
              </div>
            </div>
          )}

          {v.stage === 'EVAKUASI' && resident && (
            <Link
              to={`/evakuasi/${resident.token}`}
              className="block text-center mt-4 px-6 py-4 rounded-xl bg-red-600 text-white font-bold text-lg hover:bg-red-500 transition animate-pulse"
            >
              🏃 LIHAT RUTE EVAKUASI SAYA →
            </Link>
          )}
        </>
      )}
    </div>
  );
}

function compass(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}

function voiceLabel(lang: string): string {
  if (lang === 'jv') return 'Bahasa Jawa';
  if (lang === 'su') return 'Bahasa Sunda';
  return 'Tidak ada (teks saja)';
}
