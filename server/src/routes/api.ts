import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { CONFIG } from '../config.js';
import {
  createAuthToken,
  requireAuth,
  updateAdminPassword,
  verifyAdminPassword,
} from '../auth.js';
import {
  addMessage,
  createProductMedia,
  deleteLead,
  deleteProductMedia,
  findLeadById,
  findProductMediaById,
  getDashboardMetrics,
  getProductConfig,
  getRemarketingCampaign,
  getSettings,
  listLeads,
  listMessages,
  listProductMedia,
  listRemarketingCampaigns,
  listRemarketingItems,
  updateLead,
  updateProductConfig,
  updateProductMedia,
  updateSettings,
  upsertLeadByJid,
} from '../db/database.js';
import {
  generateAIReply,
  generateRemarketingSuggestion,
  type SimpleTurn,
} from '../ai/aiService.js';
import { whatsappService } from '../whatsapp/whatsappService.js';
import { remarketingService } from '../services/remarketingService.js';
import type { LeadStage, MediaKind } from '../types.js';
import type { Server as SocketIOServer } from 'socket.io';

const mediaStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(CONFIG.mediaDir, { recursive: true });
    cb(null, CONFIG.mediaDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 10);
    const safeExt = /^[.\w]+$/.test(ext) ? ext : '';
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
    cb(null, name);
  },
});

const uploadMedia = multer({
  storage: mediaStorage,
  limits: { fileSize: 30 * 1024 * 1024 }, // 30 MB
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype.startsWith('image/') ||
      file.mimetype.startsWith('video/')
    ) {
      cb(null, true);
    } else {
      cb(new Error('Envie apenas arquivos de imagem (JPG, PNG, WEBP) ou vídeo (MP4, MOV, WEBM).'));
    }
  },
});

export function createApiRouter(io: SocketIOServer): Router {
  const router = Router();

  // --- Health check (public) ---
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      whatsapp: whatsappService.getState().status,
      timestamp: new Date().toISOString(),
    });
  });

  // --- Auth ---
  router.post('/auth/login', (req, res) => {
    const password = String(req.body?.password || '');
    if (!verifyAdminPassword(password)) {
      res.status(401).json({ error: 'Senha incorreta.' });
      return;
    }
    res.json({ token: createAuthToken() });
  });

  // Protected routes below
  router.use(requireAuth);

  router.get('/auth/me', (_req, res) => {
    res.json({ authenticated: true });
  });

  router.post('/auth/password', (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '').trim();
    if (!verifyAdminPassword(currentPassword)) {
      res.status(400).json({ error: 'Senha atual incorreta.' });
      return;
    }
    if (newPassword.length < 4) {
      res.status(400).json({ error: 'A nova senha precisa ter pelo menos 4 caracteres.' });
      return;
    }
    updateAdminPassword(newPassword);
    res.json({ ok: true });
  });

  // --- Dashboard ---
  router.get('/dashboard', (_req, res) => {
    res.json({
      metrics: getDashboardMetrics(),
      whatsapp: whatsappService.getState(),
      settings: {
        ai_enabled: getSettings().ai_enabled,
        ai_provider: getSettings().ai_provider,
        has_api_key: Boolean(
          getSettings().ai_provider === 'groq'
            ? getSettings().groq_api_key
            : getSettings().gemini_api_key
        ),
      },
      activeRemarketingId: remarketingService.getActiveCampaignId(),
    });
  });

  // --- WhatsApp controls ---
  router.get('/whatsapp/status', (_req, res) => {
    res.json(whatsappService.getState());
  });

  router.post('/whatsapp/connect', async (_req, res) => {
    whatsappService.connect().catch(() => {});
    res.json(whatsappService.getState());
  });

  router.post('/whatsapp/disconnect', async (req, res) => {
    const clearSession = Boolean(req.body?.clearSession);
    await whatsappService.disconnect(clearSession);
    res.json(whatsappService.getState());
  });

  // --- Product / Knowledge Base ---
  router.get('/product', (_req, res) => {
    res.json(getProductConfig());
  });

  router.put('/product', (req, res) => {
    const updated = updateProductConfig(req.body || {});
    res.json(updated);
  });

  router.post('/product/simulate', async (req, res) => {
    try {
      const history = Array.isArray(req.body?.history)
        ? (req.body.history as SimpleTurn[])
        : [];
      const leadName = req.body?.leadName
        ? String(req.body.leadName)
        : 'Cliente Teste';

      if (history.length === 0) {
        res.status(400).json({ error: 'Envie uma mensagem para testar a IA.' });
        return;
      }

      const result = await generateAIReply({ history, leadName });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // --- Product Media (Demonstration Images & Videos) ---
  router.get('/media', (_req, res) => {
    res.json(listProductMedia());
  });

  router.get('/media/file/:filename', (req, res) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!filename || filename !== req.params.filename) {
      res.status(400).json({ error: 'Arquivo inválido.' });
      return;
    }
    const fullPath = path.join(CONFIG.mediaDir, filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    res.sendFile(fullPath);
  });

  router.post('/media', (req, res) => {
    uploadMedia.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Erro ao fazer upload da mídia (máx. 30 MB).',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Selecione uma imagem ou vídeo.' });
        return;
      }

      const kind: MediaKind = file.mimetype.startsWith('video/')
        ? 'video'
        : 'image';
      const title =
        String(req.body?.title || '').trim() ||
        path.parse(file.originalname).name ||
        (kind === 'video' ? 'Vídeo de Demonstração' : 'Imagem de Demonstração');
      const caption = String(req.body?.caption || '');
      const triggerHint = String(req.body?.trigger_hint || '');

      const created = createProductMedia({
        title,
        kind,
        mime_type: file.mimetype,
        filename: file.filename,
        original_name: file.originalname,
        size_bytes: file.size,
        caption,
        trigger_hint: triggerHint,
      });

      res.status(201).json(created);
    });
  });

  router.patch('/media/:id', (req, res) => {
    const id = Number(req.params.id);
    const body = req.body || {};
    const updated = updateProductMedia(id, {
      ...(body.title !== undefined ? { title: String(body.title) } : {}),
      ...(body.caption !== undefined ? { caption: String(body.caption) } : {}),
      ...(body.trigger_hint !== undefined
        ? { trigger_hint: String(body.trigger_hint) }
        : {}),
    });
    if (!updated) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    res.json(updated);
  });

  router.delete('/media/:id', (req, res) => {
    const id = Number(req.params.id);
    const removed = deleteProductMedia(id);
    if (!removed) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    try {
      const fullPath = path.join(CONFIG.mediaDir, removed.filename);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // ignore disk cleanup error
    }
    res.json({ ok: true });
  });

  // --- Settings ---
  router.get('/settings', (_req, res) => {
    res.json(getSettings());
  });

  router.put('/settings', (req, res) => {
    const updated = updateSettings(req.body || {});
    io.emit('settings:update', updated);
    res.json(updated);
  });

  // --- Leads / CRM ---
  router.get('/leads', (req, res) => {
    const leads = listLeads({
      search: req.query.search ? String(req.query.search) : undefined,
      stage: req.query.stage ? String(req.query.stage) : undefined,
      purchased: req.query.purchased ? String(req.query.purchased) : undefined,
      ai_paused: req.query.ai_paused ? String(req.query.ai_paused) : undefined,
      inactive_hours: req.query.inactive_hours
        ? Number(req.query.inactive_hours)
        : undefined,
    });
    res.json(leads);
  });

  router.post('/leads', (req, res) => {
    const rawPhone = String(req.body?.phone || '').replace(/\D/g, '');
    const name = String(req.body?.name || '').trim();
    const source = String(req.body?.source || 'Manual').trim();

    if (rawPhone.length < 10) {
      res.status(400).json({
        error: 'Informe um número de WhatsApp válido com DDD e DDI (ex.: 5511999999999).',
      });
      return;
    }

    const jid = `${rawPhone}@s.whatsapp.net`;
    const { lead } = upsertLeadByJid(jid, name || rawPhone, source);
    io.emit('lead:update', lead);
    res.status(201).json(lead);
  });

  router.get('/leads/:id', (req, res) => {
    const lead = findLeadById(Number(req.params.id));
    if (!lead) {
      res.status(404).json({ error: 'Lead não encontrado.' });
      return;
    }
    res.json(lead);
  });

  router.patch('/leads/:id', (req, res) => {
    const id = Number(req.params.id);
    const body = req.body || {};
    const validStages: LeadStage[] = [
      'new',
      'talking',
      'interested',
      'no_reply',
      'purchased',
      'lost',
    ];

    if (body.stage !== undefined && !validStages.includes(body.stage)) {
      res.status(400).json({ error: 'Etapa do funil inválida.' });
      return;
    }

    const updated = updateLead(id, {
      ...(body.name !== undefined ? { name: String(body.name) } : {}),
      ...(body.stage !== undefined ? { stage: body.stage as LeadStage } : {}),
      ...(body.purchased !== undefined ? { purchased: Boolean(body.purchased) } : {}),
      ...(body.sale_value !== undefined
        ? {
            sale_value:
              body.sale_value === null || body.sale_value === ''
                ? null
                : Number(body.sale_value),
          }
        : {}),
      ...(body.ai_paused !== undefined ? { ai_paused: Boolean(body.ai_paused) } : {}),
      ...(body.notes !== undefined ? { notes: String(body.notes) } : {}),
      ...(body.source !== undefined ? { source: String(body.source) } : {}),
    });

    if (!updated) {
      res.status(404).json({ error: 'Lead não encontrado.' });
      return;
    }

    io.emit('lead:update', updated);
    res.json(updated);
  });

  router.delete('/leads/:id', (req, res) => {
    const id = Number(req.params.id);
    const ok = deleteLead(id);
    if (!ok) {
      res.status(404).json({ error: 'Lead não encontrado.' });
      return;
    }
    io.emit('lead:delete', { id });
    res.json({ ok: true });
  });

  router.post('/leads/:id/read', (req, res) => {
    const updated = updateLead(Number(req.params.id), { unread_count: 0 });
    if (!updated) {
      res.status(404).json({ error: 'Lead não encontrado.' });
      return;
    }
    io.emit('lead:update', updated);
    res.json(updated);
  });

  // --- Messages (Human reply from panel) ---
  router.get('/leads/:id/messages', (req, res) => {
    const id = Number(req.params.id);
    const lead = findLeadById(id);
    if (!lead) {
      res.status(404).json({ error: 'Lead não encontrado.' });
      return;
    }
    res.json(listMessages(id, 150));
  });

  router.post('/leads/:id/messages', async (req, res) => {
    const id = Number(req.params.id);
    const lead = findLeadById(id);
    if (!lead) {
      res.status(404).json({ error: 'Lead não encontrado.' });
      return;
    }

    const body = String(req.body?.body || '').trim();
    const mediaId = req.body?.mediaId ? Number(req.body.mediaId) : null;
    const media = mediaId ? findProductMediaById(mediaId) : undefined;

    if (mediaId && !media) {
      res.status(404).json({ error: 'Mídia selecionada não encontrada.' });
      return;
    }
    if (!body && !media) {
      res.status(400).json({ error: 'Digite uma mensagem ou selecione uma mídia.' });
      return;
    }

    try {
      let waId: string | null;
      const finalBody = media ? body || media.caption : body;
      if (media) {
        waId = await whatsappService.sendMedia(lead.jid, media, finalBody);
      } else {
        waId = await whatsappService.sendText(lead.jid, finalBody, false);
      }
      const saved = addMessage({
        lead_id: lead.id,
        sender: 'human',
        body: finalBody,
        whatsapp_id: waId,
        media_id: media?.id ?? null,
        media_kind: media?.kind ?? null,
        media_url: media?.url ?? null,
        media_title: media?.title ?? null,
      });

      const settings = getSettings();
      let finalLead = saved ? saved.lead : lead;
      if (settings.auto_pause_on_human_reply && !finalLead.ai_paused) {
        finalLead = updateLead(lead.id, { ai_paused: true }) || finalLead;
      }

      if (saved) {
        io.emit('message:new', { message: saved.message, lead: finalLead });
        res.status(201).json({ message: saved.message, lead: finalLead });
      } else {
        res.status(200).json({ lead: finalLead });
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // --- Remarketing ---
  router.get('/remarketing/campaigns', (_req, res) => {
    res.json({
      activeCampaignId: remarketingService.getActiveCampaignId(),
      campaigns: listRemarketingCampaigns(20),
    });
  });

  router.get('/remarketing/campaigns/:id', (req, res) => {
    const id = Number(req.params.id);
    const campaign = getRemarketingCampaign(id);
    if (!campaign) {
      res.status(404).json({ error: 'Campanha não encontrada.' });
      return;
    }
    res.json({
      campaign,
      items: listRemarketingItems(id),
    });
  });

  router.post('/remarketing/start', (req, res) => {
    try {
      const leadIds = Array.isArray(req.body?.leadIds)
        ? req.body.leadIds.map(Number).filter((n: number) => Number.isFinite(n))
        : [];
      const messageTemplate = String(req.body?.messageTemplate || '');
      const mediaId = req.body?.mediaId ? Number(req.body.mediaId) : null;
      const settings = getSettings();
      const minDelaySec = Number(
        req.body?.minDelaySec ?? settings.remarketing_min_delay_sec
      );
      const maxDelaySec = Number(
        req.body?.maxDelaySec ?? settings.remarketing_max_delay_sec
      );
      const excludePurchased = req.body?.excludePurchased !== false;

      const result = remarketingService.startCampaign({
        leadIds,
        messageTemplate,
        mediaId,
        minDelaySec,
        maxDelaySec,
        excludePurchased,
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post('/remarketing/cancel', (_req, res) => {
    const cancelled = remarketingService.cancelActiveCampaign();
    res.json({ cancelled });
  });

  router.post('/remarketing/suggest', async (req, res) => {
    try {
      const objective = req.body?.objective ? String(req.body.objective) : '';
      const suggestion = await generateRemarketingSuggestion(objective);
      res.json({ suggestion });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return router;
}
