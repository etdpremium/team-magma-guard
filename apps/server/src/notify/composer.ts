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

Aturan wajib:
- Tulis dalam Bahasa Indonesia baku, hangat, tenang, dan JELAS.
- Pertahankan SEMUA angka, nama gunung, nama lokasi, dan jarak PERSIS seperti sumbernya.
- Dilarang menerka, menambahkan informasi yang tidak ada di sumber, dan dilarang menggunakan kata "prediksi".
- Maksimum 3 paragraf pendek. Gunakan kalimat pendek.
- Jangan gunakan emoji atau tanda pagar.
- Untuk pesan SIAGA: jelaskan bahwa ini hanya himbauan kewaspadaan, belum perlu mengungsi, arahkan untuk memantau link.
- Untuk pesan EVAKUASI: instruksi harus langsung dan tegas, sebutkan tujuan dan link rute pribadi.
- Untuk pesan AMAN: jelaskan bahwa status telah turun dan warga dapat kembali dengan tetap waspada.`;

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
- Indikator Eskalasi sistem ( transparan, rule-based): ${input.indexScore}/100 (${input.indexLabel})
- Arah angin: ${input.windDirText ?? 'tidak diketahui'}
- Link tindakan pribadi warga: ${input.actionLink}
- Link resmi MAGMA: ${input.shareUrl}

 Buatkan pesan ${stageWord(input.stage)}.`;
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
    const audio = await this.tts.tts(voiceScript, input.voiceLang as ElevenLang, undefined, 'opus');
    const key = `voice/${input.stage.toLowerCase()}-${input.voiceLang}-${Date.now()}.opus`;
    await this.blobs.put(key, audio, 'audio/ogg');
    return audio;
  }

  private async translateForVoice(input: ComposeInput, text: string): Promise<string> {
    const langName =
      input.voiceLang === 'jv' ? 'Bahasa Jawa (ngoko, hangat)' : 'Bahasa Sunda (halus, hangat)';
    const out = await this.groq.chat(
      [
        {
          role: 'system',
          content:
            'Anda penerjemah ke ' + langName + ' untuk pesan darurat. Pertahankan semua angka, nama gunung, nama lokasi, dan instruksi persis. Hasil: maksimal 4 kalimat, langsung ke instruksi. Tanpa penjelasan tambahan.',
        },
        { role: 'user', content: text },
      ],
      220,
    );
    return out.trim().length > 10 ? out.trim() : text;
  }
}

function stageWord(stage: ComposeInput['stage']): string {
  if (stage === 'SIAGA') return 'himbauan SIAGA (belum perlu mengungsi, arahkan memantau link)';
  if (stage === 'EVAKUASI') return 'instruksi EVAKUASI (tegas, sebut tujuan dan link rute pribadi)';
  return 'pemberitahuan bahwa kondisi telah AMAN/status turun';
}

/** Short fallback voice script when the regional translation is unavailable. */
function condense(text: string): string {
  const firstSentences = text.split(/(?<=[.!?])\s/).slice(0, 2).join(' ');
  return firstSentences.slice(0, 300);
}

/** Deterministic fallback used when the LLM is unreachable. Always safe wording. */
export function fallbackText(input: ComposeInput): string {
  const head = `[MAGMA-Guard] ${input.volcanoName} — ${input.levelLabel}`;
  if (input.stage === 'SIAGA') {
    return (
      `${head}\n\nWarga sekalian, tingkatkan kewaspadaan. ` +
      `Indikator Eskalasi ${input.indexScore}/100 (${input.indexLabel}). ` +
      `Saat ini BELUM perlu mengungsi.\n\n` +
      `Pantau perkembangan resmi di link pribadi Anda: ${input.actionLink}\n` +
      `Sumber resmi: ${input.shareUrl}`
    );
  }
  if (input.stage === 'EVAKUASI') {
    return (
      `${head} — INSTRUKSI EVAKUASI\n\n` +
      `Warga sekalian, Segera evakuasi dengan tenang menuju titik kumpul aman. ` +
      `Rute pribadi yang menghindari sebaran abu ada di link ini: ${input.actionLink}\n\n` +
      `Sumber resmi: ${input.shareUrl}`
    );
  }
  return (
    `${head}\n\nStatus telah turun. Warga dapat kembali beraktivitas dengan tetap waspada. ` +
    `Pantau informasi resmi: ${input.shareUrl}`
  );
}
