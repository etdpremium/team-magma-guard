/**
 * Message composer.
 *
 * Two message types (design pillars):
 *  - TIPE-A (SIAGA):  "pantau web ini"  — short text + personal /pantau link.
 *  - TIPE-B (EVAKUASI): actionable text + personal /evakuasi/<token> link with
 *    a wind-aware route, PLUS a second voice note in the regional language.
 *
 * Groq writes/condenses the Indonesian copy from the official MAGMA source
 * text (never invents numbers). ElevenLabs turns it into a regional voice.
 */

import type { AppConfig } from '../env.js';
import type { GroqClient } from './groq.js';
import type { ElevenLabsClient, ElevenLang } from './tts.js';
import type { BlobStore } from '../blobs.js';

export interface ComposeInput {
  stage: 'SIAGA' | 'EVAKUASI' | 'ALL_CLEAR';
  volcanoName: string;
  levelLabel: string; // e.g. "Level III (Siaga)"
  indexScore: number;
  indexLabel: string;
  sourceExcerpt: string; // official MAGMA description (for grounding)
  shareUrl: string; // official MAGMA link
  actionLink: string; // personal web link
  windDirText: string | null; // e.g. "tenggara"
  voiceLang: 'none' | 'jv' | 'su';
}

export interface ComposedMessage {
  text: string;
  voice: Uint8Array | null;
  voiceExt: 'opus' | null;
}

const SYSTEM_PROMPT = `Anda penyusun pesan peringatan dini resmi untuk warga gunung api, bekerja untuk sistem MAGMA-Guard yang menggunakan data resmi PVMBG.

Gaya: INSTRUKSI SINGKAT, to-the-point. Seperti pengumuman darurat yang tegas.
Bukan narasi atau cerita. Tidak ada kata "saat ini", "sedang", "berada pada", "diharapkan".

Aturan wajib:
- Bahasa Indonesia baku, tenang, tegas, JELAS.
- Wajib menyebut: nama gunung, level resmi, dan Indikator (angka/100).
- Pertahankan SEMUA angka, nama gunung, nama lokasi PERSIS seperti sumbernya.
- Dilarang menerka, menambah informasi yang tidak ada, dilarang kata "prediksi".
- MAKSIMUM 2 KALIMAT PENDEK. Mulai langsung dengan nama gunung.
- WAJIB menyertakan link tindakan pribadi warga di akhir pesan sebagai URL BIASA,
  ditulis PERSIS seperti yang diberikan (tanpa markdown, tanpa tanda kurung).
- Setelah link, JANGAN tambahkan kalimat penutup apa pun. Pesan teks berakhir
  pada link tersebut.
- SIAGA: status + angka + "waspada, belum perlu mengungsi".
- EVAKUASI: perintah tegas "segera evakuasi ke posko terdekat".
- AMAN: status aman, kembali beraktivitas, tetap waspada.
- DILARANG menggunakan bahasa daerah di pesan teks — bahasa daerah hanya
  untuk voice note.`;

export class MessageComposer {
  constructor(
    private readonly cfg: Pick<AppConfig, 'publicBaseUrl'>,
    private readonly groq: GroqClient,
    private readonly tts: ElevenLabsClient,
    private readonly blobs: BlobStore,
  ) {}

  /** Compose + synthesize one message for one resident. */
  async compose(input: ComposeInput): Promise<ComposedMessage> {
    const text = await this.composeText(input).catch(() => fallbackText(input));
    let voice: Uint8Array | null = null;
    let voiceExt: 'opus' | null = null;

    // Voice note dibangkitkan untuk setiap tahap (SIAGA maupun EVAKUASI)
    // selama warga memilih bahasa daerah. Voice adalah upaya terbaik:
    // jika gagal, teks tetap dikirim.
    if (input.voiceLang !== 'none') {
      try {
        voice = await this.synthesize(input, text);
        voiceExt = 'opus';
      } catch (err) {
        console.error('[composer] voice synthesis failed:', err instanceof Error ? err.message : err);
        voice = null; // text still goes out; voice is a best-effort upgrade
      }
    }

    return { text, voice, voiceExt };
  }

  private async composeText(input: ComposeInput): Promise<string> {
    const prompt = `Sumber resmi MAGMA/PVMBG (ringkaslah ini, jangan tambah apa-apa):
${input.sourceExcerpt}

Konteks:
- Gunung: ${input.volcanoName}
- Status resmi: ${input.levelLabel}
- Indikator Eskalasi sistem (transparan, rule-based): ${input.indexScore}/100 (${input.indexLabel})
- Arah angin: ${input.windDirText ?? 'tidak diketahui'}
- Link tindakan pribadi warga: ${input.actionLink}
- Link resmi MAGMA: ${input.shareUrl}

Buatkan pesan ${stageWord(input.stage)}. Sertakan link tindakan pribadi warga ini di akhir pesan sebagai URL biasa: ${input.actionLink}`;
    void this.cfg;
    const out = await this.groq.chat(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      320,
    );
    const cleaned = out.replace(/```json|```/g, '').trim();
    return cleaned.length > 20 ? cleaned : fallbackText(input);
  }

  private async synthesize(input: ComposeInput, text: string): Promise<Uint8Array> {
    // Voice note carries the same core instruction, condensed, regional language.
    const voiceScript = await this.translateForVoice(input, text).catch((err) => {
      console.error('[composer] regional translation failed, using Indonesian:', err instanceof Error ? err.message : err);
      return condense(text);
    });
    console.log(`[composer] voice script (${input.voiceLang}): ${voiceScript}`);
    const audio = await this.tts.tts(voiceScript, input.voiceLang as ElevenLang, undefined, 'opus');
    const key = `voice/${input.stage.toLowerCase()}-${input.voiceLang}-${Date.now()}.opus`;
    await this.blobs.put(key, audio, 'audio/ogg');
    return audio;
  }

  private async translateForVoice(input: ComposeInput, text: string): Promise<string> {
    // Tata letak notifikasi: pesan TEKS (lengkap, berisi link) di atas, voice
    // note di bawahnya. Voice = ringkasan bahasa daerah yang SINGKAT dan
    // TIDAK membacakan URL — cukup diakhiri ajakan "cek website di atas"
    // (website yang dimaksud = pesan teks di atasnya).
    const withoutLink = text.replace(/https?:\/\/\S+/g, '').replace(/\s{2,}/g, ' ').trim();
    const langName =
      input.voiceLang === 'jv' ? 'Bahasa Jawa (ngoko, hangat)' : 'Bahasa Sunda (halus, hangat)';
    const closing =
      input.voiceLang === 'jv'
        ? 'Pantau halaman web ana ing dhuwur.'
        : 'Mangga pariksa halaman wéb di luhur.';
    const out = await this.groq.chat(
      [
        {
          role: 'system',
          content:
            'Anda penerjemah ke ' + langName + ' untuk pesan darurat singkat. Pertahankan nama gunung, angka level resmi, dan instruksi utama persis. Hasil: MAKSIMAL 2 KALIMAT SINGKAT, langsung ke instruksi. Dilarang menyalin atau menyebutkan URL/link apa pun. Tanpa penjelasan tambahan.',
        },
        { role: 'user', content: withoutLink },
      ],
      160,
    );
    const body = out.trim().length > 10 ? out.trim() : withoutLink;
    return body.endsWith(closing) ? body : `${body} ${closing}`;
  }
}

function stageWord(stage: ComposeInput['stage']): string {
  if (stage === 'SIAGA') return 'himbauan SIAGA (belum perlu mengungsi, arahkan memantau link)';
  if (stage === 'EVAKUASI') return 'instruksi EVAKUASI (tegas, sebut tujuan dan link rute pribadi)';
  return 'pemberitahuan bahwa kondisi telah AMAN/status turun';
}

/** Short fallback voice script when the regional translation is unavailable. */
function condense(text: string): string {
  // Tanpa URL — link ada di pesan teks di atas voice note.
  const noLink = text.replace(/https?:\/\/\S+/g, '').replace(/\s{2,}/g, ' ').trim();
  const firstSentences = noLink.split(/(?<=[.!?])\s/).slice(0, 2).join(' ');
  return firstSentences.slice(0, 300);
}

/** Deterministic fallback used when the LLM is unreachable. Always safe wording. */
export function fallbackText(input: ComposeInput): string {
  const head = `[MAGMA-Guard] ${input.volcanoName} ${input.levelLabel}`;
  if (input.stage === 'SIAGA') {
    return `${head}. Indikator ${input.indexScore}/100. Waspada. Belum perlu mengungsi. ${input.actionLink}`;
  }
  if (input.stage === 'EVAKUASI') {
    return `${head}. Indikator ${input.indexScore}/100. SEGERA EVAKUASI ke posko terdekat. Bawa barang penting saja. ${input.actionLink}`;
  }
  return `${head}. Status AMAN. Kembali beraktivitas. Tetap waspada. ${input.actionLink}`;
}
