import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost, sseUrl, type PantauData, type VolcanoView } from '../api.js';
import Icon from '../components/Icon.js';
import { StagePill, DonutScore, HBarChart } from '../components/charts.js';

export default function Pantau() {
  const [params] = useSearchParams();
  const token =
    params.get('t') ??
    (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mg-token') ?? '' : '');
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
      <div className="min-h-full grid place-items-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-500">
          <Icon name="activity" size={20} className="animate-pulse" />
          Memuat data pantauan…
        </div>
      </div>
    );
  }

  const anySiaga = data.volcanoes.some((v) => v.stage !== 'NORMAL');
  // Warga diasosiasikan ke gunung api terdekat rumahnya (saat daftar, server hitung nearest).
  // Gunung itu ditampilkan pertama dengan badge "Gunung Anda" — sisanya sebagai konteks.
  const myCode = data.resident?.volcano_code ?? null;
  const sorted = [...data.volcanoes].sort((a, b) => {
    if (a.code === myCode) return -1;
    if (b.code === myCode) return 1;
    return 0;
  });

  return (
    <div className="min-h-full bg-slate-50 flex flex-col">
      <header className="shrink-0 border-b border-slate-200 px-4 md:px-6 py-3 bg-white shadow-sm">
        <div className="mx-auto max-w-3xl flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-magma-600 text-white">
              <Icon name="volcano" size={22} />
            </span>
            <div>
              <h1 className="text-lg font-bold leading-tight text-slate-900">Pantauan Warga</h1>
              <p className="text-[11px] text-slate-400">
                Himbauan dini otomatis dari MAGMA · {data.resident ? data.resident.name : 'umum'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            {data.dataSource && (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium ${
                  data.dataSource.live
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
                title={
                  data.dataSource.lastFetchedAt
                    ? `Data ${new Date(data.dataSource.lastFetchedAt).toLocaleString('id-ID')} WIB`
                    : 'Belum ada data'
                }
              >
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    data.dataSource.live ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                {data.dataSource.live ? 'MAGMA LIVE' : 'SNAPSHOT'}
              </span>
            )}
            {updated && (
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <Icon name="clock" size={13} />
                {updated}
              </span>
            )}
            <button
              onClick={() => {
                sessionStorage.removeItem('mg-token');
                window.location.href = '/';
              }}
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-700"
            >
              <Icon name="logout" size={14} />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-3xl w-full p-5 pt-6 flex-1">
        {data.resident && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 mb-6">
            <div className="flex items-center gap-3">
              <span className="grid place-items-center w-10 h-10 rounded-lg bg-blue-50 text-blue-600">
                <Icon name="users" size={20} />
              </span>
              <div>
                <div className="text-[11px] text-slate-500 uppercase tracking-wider">Terdaftar sebagai</div>
                <div className="text-lg font-bold text-slate-900 leading-tight">{data.resident.name}</div>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 flex items-center gap-1.5">
              <Icon name={data.resident.voice_language === 'none' ? 'message' : 'radio'} size={14} />
              {voiceLabel(data.resident.voice_language)}
            </div>
          </div>
        )}

        {!anySiaga && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 mb-6">
            <div className="flex items-start gap-3">
              <span className="grid place-items-center w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                <Icon name="check" size={20} />
              </span>
              <div>
                <div className="font-semibold text-emerald-900">Semua gunung api dalam tahap NORMAL</div>
                <div className="text-sm text-emerald-700 mt-0.5">
                  Belum ada himbauan aktif. Halaman ini diperbarui otomatis.
                </div>
              </div>
            </div>
          </div>
        )}

        {sorted.map((v) => (
          <VolcanoCard key={v.code} v={v} resident={data.resident} checklist={data.checklist} token={token} />
        ))}

        <div className="mt-8 text-xs text-slate-500 leading-relaxed space-y-1.5">
          <div>
            Sumber data: <strong>MAGMA Indonesia, PVMBG</strong>
            {data.dataSource && (
              <>
                {' '}·{' '}
                <span className={data.dataSource.live ? 'text-emerald-600 font-medium' : 'text-amber-600 font-medium'}>
                  {data.dataSource.live ? 'live API' : 'snapshot tercatat'}
                </span>
                {data.dataSource.lastFetchedAt && (
                  <span className="text-slate-400">
                    {' '}· data {new Date(data.dataSource.lastFetchedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB
                  </span>
                )}
              </>
            )}
          </div>
          <div className="text-slate-400">
            Status &amp; tingkat aktivitas ditampilkan apa adanya sesuai sumber resmi MAGMA. Indikator Eskalasi
            adalah indeks rule-based dari data resmi — bersifat himbauan dini, <strong>bukan prediksi erupsi</strong>.
          </div>
          <div className="text-slate-400">
            Aplikasi ini bukan kanal peringatan resmi PVMBG. Keputusan evakuasi mengikuti otoritas setempat.
          </div>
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
      className={`rounded-2xl shadow-sm p-6 mb-5 border transition fade-in ${
        v.stage === 'EVAKUASI'
          ? 'bg-red-50 border-red-400'
          : v.stage === 'SIAGA'
            ? 'bg-orange-50 border-orange-300'
            : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="text-2xl font-bold text-slate-900">{v.name}</div>
            {resident?.volcano_code === v.code && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-50 border border-cyan-200 text-cyan-700 text-[11px] font-bold tracking-wide">
                <Icon name="pin" size={11} />
                GUNUNG ANDA
              </span>
            )}
          </div>
          <div className="text-sm text-slate-600">{v.levelLabel}</div>
        </div>
        <StagePill stage={v.stage} />
      </div>

      {active && (
        <>
          <div className="bg-white rounded-xl p-5 my-4 border border-slate-200">
            <div className="flex items-center gap-5 flex-wrap">
              <DonutScore score={v.indexScore} label={`Indikator Eskalasi ${v.indexScore} dari 100`} />
              <div className="flex-1 min-w-[200px]">
                <div className="flex items-baseline justify-between mb-3">
                  <div className="font-semibold text-slate-800 text-sm">Indikator Eskalasi</div>
                  <div className="text-xs text-slate-500">bobot kontribusi per faktor</div>
                </div>
                <HBarChart
                  items={v.indexFactors.map((f) => ({
                    label: f.label,
                    value: f.contribution,
                    caption: `+${f.contribution.toFixed(0)}`,
                  }))}
                />
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-400">
              Indeks rule-based dari data resmi MAGMA (Level, VEN, VONA, VAR, tingkat kegiatan).
              Hanya memicu tahap SIAGA — bukan perintah evakuasi.
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 my-4">
            {v.wind && (
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  <Icon name="wind" size={14} />
                  Arah angin
                </div>
                <div className="text-sm text-slate-800">
                  <strong className="capitalize">{compass(v.wind.bearingDeg)}</strong> ·{' '}
                  {Math.round(v.wind.speedKmh)} km/jam
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Sektor potensi hujan abu ke arah tersebut.
                </div>
              </div>
            )}
            {v.danger && v.danger.sectors.length > 0 && (
              <div className="bg-white rounded-xl p-4 border border-slate-200">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  <Icon name="alert" size={14} />
                  Sektor bahaya (VAR)
                </div>
                <div className="text-sm text-slate-800">
                  {v.danger.sectors.map((s) => `${s.dir} (${s.reachKm} km)`).join(', ')}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">Rekomendasi resmi MAGMA.</div>
              </div>
            )}
          </div>

          {v.stage === 'SIAGA' && (
            <div className="bg-white rounded-xl p-5 my-4 border border-slate-200">
              <div className="flex items-center gap-2 font-semibold text-slate-800 mb-3">
                <Icon name="shield" size={16} className="text-slate-500" />
                Mengapa belum evakuasi?
              </div>
              <ul className="text-sm text-slate-600 space-y-2">
                {[
                  'Status resmi MAGMA belum mencapai Level IV (Awas).',
                  'Belum ada Volcano Event Notice (VEN) erupsi baru untuk gunung ini.',
                  'Indikator Eskalasi hanya memicu tahap SIAGA — keputusan evakuasi tetap dari otoritas resmi.',
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5">
                    <Icon name="check" size={15} className="mt-0.5 shrink-0 text-slate-400" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {v.stage === 'SIAGA' && resident && checklist.length > 0 && (
            <div className="bg-white rounded-xl p-5 my-4 border border-slate-200">
              <div className="flex items-center gap-2 font-semibold text-slate-800 mb-3">
                <Icon name="route" size={16} className="text-slate-500" />
                Checklist kesiapan
              </div>
              <div className="space-y-2">
                {checklist.map((it) => (
                  <label key={it.item} className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer">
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
              className="group flex items-center justify-center gap-2 mt-4 px-6 py-4 rounded-xl bg-red-600 text-white font-bold text-lg hover:bg-red-500 transition"
            >
              <Icon name="route" size={20} />
              Lihat rute evakuasi saya
              <Icon name="arrow-right" size={20} className="group-hover:translate-x-1 transition-transform" />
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
  if (lang === 'jv') return 'Voice note Bahasa Jawa';
  if (lang === 'su') return 'Voice note Bahasa Sunda';
  return 'Tanpa voice note (teks saja)';
}
