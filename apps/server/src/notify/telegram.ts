/**
 * Telegram Bot API provider — alternatif channel notifikasi.
 *
 * Dipakai sebagai cadangan demo bila WhatsApp Cloud API tidak aktif
 * (mis. nomor bisnis dalam proses banding/klarifikasi). Dipilih lewat
 * env NOTIFY_PROVIDER=telegram; Telegram hanya butuh Bot Token + Chat ID,
 * tanpa verifikasi bisnis.
 *
 * Sama seperti WhatsAppProvider: sistem hanya MENGIRIM. Tidak ada webhook
 * inbound — warga tetap diarahkan ke tautan web personal /evakuasi/<token>.
 */

import type { AppConfig } from '../env.js';

export interface TgSendResult {
  ok: boolean;
  messageId: string | null;
  error: string | null;
  simulated: boolean;
}

export class TelegramProvider {
  constructor(
    private readonly cfg: Pick<AppConfig, 'telegramBotToken' | 'telegramChatId'>,
  ) {}

  async sendText(to: string, body: string, actionUrl?: string): Promise<TgSendResult> {
    // `to` (nomor telepon) tidak dipakai Telegram — chat ID dari env. Pertahankan
    // signature agar bisa ditukar dengan WhatsAppProvider secara polimorfik.
    void to;
    if (!this.cfg.telegramBotToken || !this.cfg.telegramChatId) {
      return { ok: true, messageId: null, error: null, simulated: true };
    }
    const payload: Record<string, unknown> = { chat_id: this.cfg.telegramChatId, text: body };
    // Untuk EVAKUASI, lampirkan tombol inline yang membuka halaman peringatan
    // pribadi warga (peta situasi + rute aman) — teks pesan tetap singkat & tanpa URL.
    if (actionUrl) {
      payload.reply_markup = {
        inline_keyboard: [
          [{ text: 'Buka Halaman Peringatan', url: actionUrl }],
        ],
      };
    }
    return this.send('sendMessage', payload);
  }

  async sendAudio(to: string, audioUrl: string, caption?: string): Promise<TgSendResult> {
    void to;
    if (!this.cfg.telegramBotToken || !this.cfg.telegramChatId) {
      return { ok: true, messageId: null, error: null, simulated: true };
    }
    // Telegram men-download URL ini sendiri di servernya, sehingga voice note
    // sampai sebagai audio asli (bukan sekadar tautan). Tunnel publik wajib
    // berjalan saat pengiriman supaya URL blob dapat dijangkau Telegram.
    const payload: Record<string, unknown> = { chat_id: this.cfg.telegramChatId, audio: audioUrl };
    if (caption) payload.caption = caption;
    return this.send('sendAudio', payload);
  }

  private async send(method: string, payload: Record<string, unknown>): Promise<TgSendResult> {
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.cfg.telegramBotToken}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disable_web_page_preview: true, ...payload }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        result?: { message_id?: number };
        description?: string;
      };
      if (!res.ok || !data.ok) {
        return { ok: false, messageId: null, error: data.description ?? `HTTP ${res.status}`, simulated: false };
      }
      return { ok: true, messageId: String(data.result?.message_id ?? ''), error: null, simulated: false };
    } catch (err) {
      return { ok: false, messageId: null, error: String(err), simulated: false };
    }
  }
}
