import { EventEmitter } from 'node:events';
import {
  addMessage,
  createRemarketingCampaign,
  findLeadById,
  findProductMediaById,
  getRemarketingCampaign,
  listRemarketingItems,
  updateRemarketingCampaignStats,
  updateRemarketingItem,
} from '../db/database.js';
import { whatsappService } from '../whatsapp/whatsappService.js';
import type { RemarketingCampaign } from '../types.js';

function renderTemplate(template: string, name: string, phone: string): string {
  const cleanName = name.trim();
  const isPhoneOnly = /^\d+$/.test(cleanName.replace(/\s+/g, ''));
  const firstName = isPhoneOnly || !cleanName ? '' : cleanName.split(/\s+/)[0];

  if (!firstName) {
    // Gracefully remove "{nome}" and any extra double spaces/comma artifacts
    return template
      .replace(/,?\s*\{nome\}/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  return template.replace(/\{nome\}/gi, firstName).trim();
}

function randomDelayMs(minSec: number, maxSec: number): number {
  const low = Math.max(3, Math.min(minSec, maxSec));
  const high = Math.max(low, maxSec);
  const sec = low + Math.random() * (high - low);
  return Math.round(sec * 1000);
}

class RemarketingService extends EventEmitter {
  private activeCampaignId: number | null = null;
  private cancelRequested = false;

  getActiveCampaignId(): number | null {
    return this.activeCampaignId;
  }

  startCampaign(params: {
    leadIds: number[];
    messageTemplate: string;
    mediaId?: number | null;
    minDelaySec: number;
    maxDelaySec: number;
    excludePurchased?: boolean;
  }): { campaign: RemarketingCampaign; skippedPurchased: number } {
    if (this.activeCampaignId !== null) {
      throw new Error(
        'Já existe uma campanha de remarketing em andamento. Aguarde ou cancele antes de iniciar outra.'
      );
    }

    if (whatsappService.getState().status !== 'connected') {
      throw new Error(
        'WhatsApp desconectado. Conecte via QR Code antes de disparar o remarketing.'
      );
    }

    const template = params.messageTemplate.trim();
    const media = params.mediaId ? findProductMediaById(params.mediaId) : undefined;
    if (params.mediaId && !media) {
      throw new Error('A mídia selecionada para o remarketing não foi encontrada.');
    }
    if (!template && !media) {
      throw new Error('Escreva uma mensagem ou escolha uma mídia de demonstração.');
    }

    const excludePurchased = params.excludePurchased !== false;
    const uniqueIds = Array.from(new Set(params.leadIds));
    const items: Array<{ lead_id: number; rendered_message: string }> = [];
    let skippedPurchased = 0;

    for (const id of uniqueIds) {
      const lead = findLeadById(id);
      if (!lead) continue;
      if (excludePurchased && lead.purchased === 1) {
        skippedPurchased++;
        continue;
      }
      items.push({
        lead_id: lead.id,
        rendered_message: renderTemplate(template, lead.name, lead.phone),
      });
    }

    if (items.length === 0) {
      throw new Error(
        skippedPurchased > 0
          ? 'Todos os leads selecionados já estão marcados como Comprou e foram protegidos do disparo.'
          : 'Nenhum lead válido foi selecionado para o remarketing.'
      );
    }

    const minDelay = Math.max(3, Number(params.minDelaySec || 10));
    const maxDelay = Math.max(minDelay, Number(params.maxDelaySec || 20));

    const campaign = createRemarketingCampaign({
      message_template: template || `[Mídia: ${media?.title}]`,
      media_id: media ? media.id : null,
      min_delay_sec: minDelay,
      max_delay_sec: maxDelay,
      items,
    });

    this.activeCampaignId = campaign.id;
    this.cancelRequested = false;

    this.processCampaign(campaign.id).catch((err) => {
      console.error('[Remarketing] Erro inesperado na fila:', err);
      updateRemarketingCampaignStats(campaign.id, {
        status: 'failed',
        finished_at: new Date().toISOString(),
      });
      this.activeCampaignId = null;
      this.emitUpdate(campaign.id);
    });

    return { campaign, skippedPurchased };
  }

  cancelActiveCampaign(): boolean {
    if (this.activeCampaignId === null) return false;
    this.cancelRequested = true;
    return true;
  }

  private emitUpdate(campaignId: number): void {
    const campaign = getRemarketingCampaign(campaignId);
    if (!campaign) return;
    const items = listRemarketingItems(campaignId);
    this.emit('update', { campaign, items });
  }

  private async sleepInterruptible(ms: number): Promise<void> {
    const step = 500;
    let elapsed = 0;
    while (elapsed < ms && !this.cancelRequested) {
      await new Promise((r) => setTimeout(r, Math.min(step, ms - elapsed)));
      elapsed += step;
    }
  }

  private async processCampaign(campaignId: number): Promise<void> {
    const campaign = getRemarketingCampaign(campaignId);
    if (!campaign) {
      this.activeCampaignId = null;
      return;
    }

    const items = listRemarketingItems(campaignId);
    let sentCount = 0;
    let failedCount = 0;

    this.emitUpdate(campaignId);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];

      if (this.cancelRequested) {
        updateRemarketingItem(item.id, 'skipped', 'Cancelado pelo usuário');
        continue;
      }

      const lead = findLeadById(item.lead_id);
      if (!lead) {
        updateRemarketingItem(item.id, 'skipped', 'Lead removido');
        continue;
      }

      // Safety re-check: if the lead was marked as purchased while queue was running, skip!
      if (lead.purchased === 1) {
        updateRemarketingItem(item.id, 'skipped', 'Lead marcado como Comprou');
        this.emitUpdate(campaignId);
        continue;
      }

      try {
        const media = campaign.media_id
          ? findProductMediaById(campaign.media_id)
          : undefined;
        let waId: string | null;
        if (media) {
          waId = await whatsappService.sendMedia(
            lead.jid,
            media,
            item.rendered_message
          );
        } else {
          waId = await whatsappService.sendText(
            lead.jid,
            item.rendered_message,
            true
          );
        }
        const saved = addMessage({
          lead_id: lead.id,
          sender: 'remarketing',
          body: item.rendered_message,
          whatsapp_id: waId,
          media_id: media?.id ?? null,
          media_kind: media?.kind ?? null,
          media_url: media?.url ?? null,
          media_title: media?.title ?? null,
        });
        updateRemarketingItem(item.id, 'sent');
        sentCount++;
        updateRemarketingCampaignStats(campaignId, {
          sent_count: sentCount,
          failed_count: failedCount,
        });
        if (saved) {
          this.emit('message', saved);
        }
      } catch (err) {
        failedCount++;
        updateRemarketingItem(
          item.id,
          'failed',
          err instanceof Error ? err.message : String(err)
        );
        updateRemarketingCampaignStats(campaignId, {
          sent_count: sentCount,
          failed_count: failedCount,
        });
      }

      this.emitUpdate(campaignId);

      // Delay before next message (skip after the last one)
      if (i < items.length - 1 && !this.cancelRequested) {
        const delayMs = randomDelayMs(
          campaign.min_delay_sec,
          campaign.max_delay_sec
        );
        await this.sleepInterruptible(delayMs);
      }
    }

    const finalStatus = this.cancelRequested ? 'cancelled' : 'completed';
    updateRemarketingCampaignStats(campaignId, {
      status: finalStatus,
      sent_count: sentCount,
      failed_count: failedCount,
      finished_at: new Date().toISOString(),
    });

    this.activeCampaignId = null;
    this.cancelRequested = false;
    this.emitUpdate(campaignId);
  }
}

export const remarketingService = new RemarketingService();
