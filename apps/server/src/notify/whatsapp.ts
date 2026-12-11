/**
 * WhatsApp Cloud API provider (Meta).
 *
 * IMPORTANT (design decision): this system only SENDS. We deliberately do not
 * subscribe to inbound webhooks — the zero-app UX routes residents to the web
 * (their personal /evakuasi/<token> link) instead of asking them to reply.
 * Delivery status is derived from the Graph API response: 200 + message_id =
 * "sent ✓". That keeps the whole demo runnable without a public callback URL.
 *
 * In Meta Development Mode, messages only reach the registered test recipients
 * (max 5). When WA_ENABLED=false we log instead of calling Graph API, so the
 * demo always works for the judges even with no recipients configured.
 */

import type { AppConfig } from '../env.js';

export interface WaSendResult {
  ok: boolean;
  messageId: string | null;
  error: string | null;
  simulated: boolean;
}

export class WhatsAppProvider {
  constructor(private readonly cfg: Pick<AppConfig, 'waAccessToken' | 'waPhoneNumberId' | 'waEnabled'>) {}

  async sendText(to: string, body: string, actionUrl?: string): Promise<WaSendResult> {
    // actionUrl (tombol Telegram) tidak dipakai WhatsApp — teks pesan tetap bersih.
    void actionUrl;
    return this.send(to, { type: 'text', text: { preview_url: false, body } });
  }

  async sendAudio(to: string, audioUrl: string, caption?: string): Promise<WaSendResult> {
    // Meta requires an HTTPS URL for media. caption goes as a follow-up text.
    const res = await this.send(to, { type: 'audio', audio: { link: audioUrl } });
    if (res.ok && caption) await this.sendText(to, caption);
    return res;
  }

  private async send(to: string, payload: Record<string, unknown>): Promise<WaSendResult> {
    if (!this.cfg.waEnabled || !this.cfg.waAccessToken || !this.cfg.waPhoneNumberId) {
      return { ok: true, messageId: null, error: null, simulated: true };
    }
    try {
      const res = await fetch(
        `https://graph.facebook.com/v22.0/${this.cfg.waPhoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.cfg.waAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...payload }),
          signal: AbortSignal.timeout(30_000),
        },
      );
      const data = (await res.json()) as { messages?: { id: string }[]; error?: { message: string } };
      if (!res.ok) {
        return { ok: false, messageId: null, error: data.error?.message ?? `HTTP ${res.status}`, simulated: false };
      }
      return { ok: true, messageId: data.messages?.[0]?.id ?? null, error: null, simulated: false };
    } catch (err) {
      return { ok: false, messageId: null, error: String(err), simulated: false };
    }
  }
}
