/**
 * Dispatcher — turns an EngineDecision into outbound WhatsApp notifications.
 * Implements: Tipe-A (SIAGA, text only) and Tipe-B (EVAKUASI, text + voice).
 */

import type { AppConfig } from '../env.js';
import type { Repo, ResidentRow, VolcanoRow } from '../db/repo.js';
import type { EngineDecision } from './state.js';
import type { MessageComposer } from '../notify/composer.js';
import type { WhatsAppProvider } from '../notify/whatsapp.js';
import type { TelegramProvider } from '../notify/telegram.js';
import type { BlobStore } from '../blobs.js';
import { LEVEL_NAMES } from '@magma-guard/shared';
import { compassDir } from '@magma-guard/shared';
import { SseBus } from './sse.js';
import { RoutingEngine } from '../routing/engine.js';
import { fetchOsrmRoute } from '../routing/osrm.js';

/** Abstraksi channel notifikasi — WhatsApp & Telegram keduanya memenuhi ini. */
export interface NotifyProvider {
  sendText(
    to: string,
    body: string,
    actionUrl?: string,
  ): Promise<{ ok: boolean; messageId: string | null; error: string | null; simulated: boolean }>;
  sendAudio(
    to: string,
    audioUrl: string,
    caption?: string,
  ): Promise<{ ok: boolean; messageId: string | null; error: string | null; simulated: boolean }>;
}

export class Dispatcher {
  private routing: RoutingEngine;

  constructor(
    private readonly cfg: AppConfig,
    private readonly repo: Repo,
    private readonly composer: MessageComposer,
    private readonly wa: WhatsAppProvider,
    private readonly blobs: BlobStore,
    private readonly bus: typeof SseBus,
    private readonly channel: NotifyProvider = wa,
    private readonly channelName: string = cfg.notifyProvider,
  ) {
    this.routing = new RoutingEngine({ osrmBaseUrl: cfg.osrmBaseUrl, fetchRoute: fetchOsrmRoute });
  }

  async dispatch(d: EngineDecision, volcano: VolcanoRow): Promise<number> {
    if (!d.notifyResidents) return 0;

    const eventId = `evt-${crypto.randomUUID()}`;
    const eventRow = this.repo.createEvent({
      id: eventId,
      volcano_code: d.volcanoCode,
      kind: d.eventKind ?? 'LEVEL_CHANGE',
      external_id: d.externalId ?? `sim-${Date.now()}`,
      payload: JSON.stringify({ reason: d.reason, indexScore: d.indexScore, level: d.level }),
    });
    // Idempotency: external_id yang sama pernah diproses → jangan kirim
    // notifikasi ganda (mis. poller ulang setelah fallback snapshot MAGMA).
    if (eventRow.id !== eventId) return 0;

    const residents = this.repo.residentsForVolcano(d.volcanoCode);
    const stage = d.toStage === 'EVAKUASI' ? 'EVAKUASI' : d.toStage === 'SIAGA' ? 'SIAGA' : 'ALL_CLEAR';

    for (const r of residents) {
      try {
        await this.notifyOne(d, stage, r, volcano, eventRow.id);
      } catch (err) {
        console.error(`[dispatcher] notifyOne failed for ${r.id}:`, err instanceof Error ? err.message : err);
      }
    }

    this.bus.broadcast('engine', {
      volcanoCode: d.volcanoCode,
      stage: d.toStage,
      reason: d.reason,
      reasonCode: d.reasonCode,
      indexScore: d.indexScore,
      level: d.level,
      notifications: residents.length,
    });

    return residents.length;
  }

  private async notifyOne(
    d: EngineDecision,
    stage: 'SIAGA' | 'EVAKUASI' | 'ALL_CLEAR',
    r: ResidentRow,
    volcano: VolcanoRow,
    eventId: string,
  ): Promise<void> {
    const actionLink =
      stage === 'EVAKUASI'
        ? `${this.cfg.publicBaseUrl}/evakuasi/${r.token}`
        : `${this.cfg.publicBaseUrl}/pantau?t=${r.token}`;

    const message = await this.composer.compose({
      stage,
      volcanoName: volcano.name,
      levelLabel: LEVEL_NAMES[d.level as 1 | 2 | 3 | 4] ?? `Level ${d.level}`,
      indexScore: d.indexScore,
      indexLabel: 'Waspada',
      sourceExcerpt: d.sourceExcerpt,
      shareUrl: d.shareUrl ?? 'https://magma.esdm.go.id',
      actionLink,
      windDirText: d.wind ? compassDir(d.wind.bearingDeg) : null,
      voiceLang: r.voice_language === 'none' ? 'none' : r.voice_language as 'jv' | 'su',
    });

    let voiceUrl: string | null = null;
    if (message.voice) {
      const key = `voice/${r.id}-${stage}-${Date.now()}.opus`;
      voiceUrl = await this.blobs.put(key, message.voice, 'audio/ogg');
    }

    this.repo.enqueueNotification({
      id: `ntf-${crypto.randomUUID()}`,
      event_id: eventId,
      resident_id: r.id,
      stage,
      text: message.text,
      voice_url: voiceUrl,
    });
  }

  /** Pump: send queued notifications through the provider (with retry). */
  async pump(): Promise<number> {
    const pending = this.repo.pendingNotifications();
    let sent = 0;
    for (const n of pending) {
      // Setiap notifikasi dipompa secara mandiri — kegagalan satu pesan tidak
      // boleh menggagalkan seluruh antrian.
      try {
        const evt = this.repo.recentEvents(50).find((e) => e.id === n.event_id);
        if (!evt) {
          console.warn(`[pump] event ${n.event_id} tidak ditemukan — notifikasi ${n.id} dilewati`);
          continue;
        }
        const resident = this.repo.residentsForVolcano(evt.volcano_code).find((r) => r.id === n.resident_id);
        if (!resident) {
          console.warn(`[pump] warga ${n.resident_id} tidak ditemukan — notifikasi ${n.id} dilewati`);
          continue;
        }

        // Link website biasa sudah disertakan di dalam teks pesan (disusun
        // composer) — tidak ada inline button Telegram, sehingga setiap warga
        // menerima tepat 2 pesan: 1 teks + 1 voice note.
        const result = await this.channel.sendText(resident.phone, n.text);
        if (result.ok) {
          this.repo.markNotification(n, result.simulated ? 'simulated' : 'sent', null, result.messageId, this.channelName);
          sent++;
          if (n.voice_url) {
            // Voice note follows the text (Rule R7: text first, voice second).
            // Hasil voice dicatat di log pengiriman (pending → terkirim/gagal).
            const voiceUrl = n.voice_url.startsWith('http') ? n.voice_url : `${this.cfg.publicBaseUrl}${n.voice_url}`;
            const voice = await this.channel.sendAudio(resident.phone, voiceUrl).catch((err: unknown) => ({
              ok: false,
              messageId: null,
              error: err instanceof Error ? err.message : String(err),
              simulated: false,
            }));
            this.repo.markVoiceDelivery(
              n,
              voice.ok ? (voice.simulated ? 'simulated' : 'sent') : 'failed',
              voice.ok ? null : voice.error,
              voice.messageId,
              this.channelName,
            );
          }
        } else {
          this.repo.failNotification(n, result.error ?? 'unknown', this.channelName);
        }
      } catch (err) {
        console.error(`[pump] notifikasi ${n.id} gagal dipompa:`, err instanceof Error ? err.message : err);
        try {
          this.repo.failNotification(n, err instanceof Error ? err.message : 'unknown', this.channelName);
        } catch {
          /* jangan biarkan pelaporan error menghentikan pump */
        }
      }
    }
    return sent;
  }
}
