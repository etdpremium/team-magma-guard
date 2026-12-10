/**
 * ElevenLabs TTS v4 client — official Javanese (jv), Sundanese (su), Indonesian (id).
 * Uses POST /v1/text-to-dialogue (verified working on the Starter plan, 2026-12-11).
 * Output format opus_48000_32 is directly sendable as a WhatsApp voice note.
 */

import type { AppConfig } from '../env.js';

export type ElevenLang = 'id' | 'jv' | 'su';

export const VOICE_IDS: Record<string, { id: string; label: string }> = {
  sarah: { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah — Mature, Reassuring' },
  eric: { id: 'cjVigY5qzO86Huf0OWal', label: 'Eric — Smooth, Trustworthy' },
  george: { id: 'JBFqnCBsd6RMkjVDRZzb', label: 'George — Deep, Authoritative' },
};

export class ElevenLabsClient {
  constructor(
    private readonly cfg: Pick<AppConfig, 'elevenApiKey' | 'elevenModel' | 'elevenVoiceId'>,
  ) {}

  /**
   * Synthesize speech. Returns audio bytes in the requested container.
   * `container` controls the output_format query param:
   *   - 'opus' → opus_48000_32 (WhatsApp voice note ready)
   *   - 'mp3' → mp3_44100_128 (browser preview)
   */
  async tts(
    text: string,
    lang: ElevenLang,
    voiceId?: string,
    container: 'opus' | 'mp3' = 'opus',
  ): Promise<Uint8Array> {
    const format = container === 'opus' ? 'opus_48000_32' : 'mp3_44100_128';
    const url = `https://api.elevenlabs.io/v1/text-to-dialogue?output_format=${format}`;
    const body = JSON.stringify({
      model_id: this.cfg.elevenModel || 'eleven_v4',
      language_code: lang,
      inputs: [{ text, voice_id: voiceId || this.cfg.elevenVoiceId }],
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': this.cfg.elevenApiKey,
        'Content-Type': 'application/json',
      },
      body,
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => '');
      throw new Error(`ElevenLabs HTTP ${res.status}: ${err.slice(0, 200)}`);
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }
}
