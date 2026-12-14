import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
  type WAMessage,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import QRCode from 'qrcode';
import { CONFIG } from '../config.js';
import {
  addMessage,
  findLeadById,
  getSettings,
  listMessages,
  updateLead,
  upsertLeadByJid,
} from '../db/database.js';
import { generateAIReply } from '../ai/aiService.js';
import type { ChatMessage, Lead, ProductMedia, WhatsAppState } from '../types.js';

function extractTextFromMessage(msg: WAMessage): string {
  const m = msg.message;
  if (!m) return '';
  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.imageMessage?.caption) return `[Imagem] ${m.imageMessage.caption}`;
  if (m.videoMessage?.caption) return `[Vídeo] ${m.videoMessage.caption}`;
  if (m.documentMessage?.caption) return `[Documento] ${m.documentMessage.caption}`;
  if (m.buttonsResponseMessage?.selectedDisplayText)
    return m.buttonsResponseMessage.selectedDisplayText;
  if (m.listResponseMessage?.title) return m.listResponseMessage.title;
  if (m.audioMessage) return '[Áudio recebido]';
  if (m.imageMessage) return '[Imagem recebida]';
  if (m.videoMessage) return '[Vídeo recebido]';
  if (m.stickerMessage) return '[Figurinha recebida]';
  return '';
}

class WhatsAppService extends EventEmitter {
  private sock: WASocket | null = null;
  private state: WhatsAppState = {
    status: 'disconnected',
    qrDataUrl: null,
    phoneNumber: null,
    pushName: null,
    lastError: null,
  };
  private reconnectTimer: NodeJS.Timeout | null = null;
  private manualDisconnect = false;
  private sentIds = new Set<string>();
  private debounceTimers = new Map<number, NodeJS.Timeout>();
  private processingLeads = new Set<number>();

  getState(): WhatsAppState {
    return { ...this.state };
  }

  private setState(patch: Partial<WhatsAppState>): void {
    this.state = { ...this.state, ...patch };
    this.emit('status', this.getState());
  }

  hasSavedSession(): boolean {
    try {
      const files = fs.readdirSync(CONFIG.baileysAuthDir);
      return files.includes('creds.json');
    } catch {
      return false;
    }
  }

  async connect(): Promise<void> {
    if (this.sock && (this.state.status === 'connecting' || this.state.status === 'connected' || this.state.status === 'qr')) {
      return;
    }

    this.manualDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setState({ status: 'connecting', lastError: null });

    try {
      fs.mkdirSync(CONFIG.baileysAuthDir, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(CONFIG.baileysAuthDir);
      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        // Fallback to bundled version if offline/blocked
      }

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: pino({ level: 'silent' }) as never,
        browser: Browsers.ubuntu('ZapCRM IA'),
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });

      this.sock = sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
            this.setState({
              status: 'qr',
              qrDataUrl,
              lastError: null,
            });
          } catch (err) {
            this.setState({
              lastError: `Erro ao gerar QR Code: ${String(err)}`,
            });
          }
        }

        if (connection === 'open') {
          const jid = sock.user?.id || '';
          const phoneNumber = jid.split(':')[0].split('@')[0] || null;
          this.setState({
            status: 'connected',
            qrDataUrl: null,
            phoneNumber,
            pushName: sock.user?.name || null,
            lastError: null,
          });
        }

        if (connection === 'close') {
          this.sock = null;
          const statusCode = (lastDisconnect?.error as Boom | undefined)?.output
            ?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut;

          if (loggedOut) {
            this.clearSessionFiles();
            this.setState({
              status: 'disconnected',
              qrDataUrl: null,
              phoneNumber: null,
              pushName: null,
              lastError: 'Sessão encerrada no WhatsApp. Escaneie o QR Code novamente.',
            });
            return;
          }

          if (this.manualDisconnect) {
            this.setState({
              status: 'disconnected',
              qrDataUrl: null,
              phoneNumber: null,
              pushName: null,
              lastError: null,
            });
            return;
          }

          this.setState({
            status: 'connecting',
            qrDataUrl: null,
            lastError: `Conexão interrompida (código ${statusCode ?? 'desconhecido'}). Reconectando...`,
          });

          this.reconnectTimer = setTimeout(() => {
            this.connect().catch(() => {});
          }, 4000);
        }
      });

      sock.ev.on('messages.upsert', async (event) => {
        if (event.type !== 'notify') return;
        for (const msg of event.messages) {
          await this.handleIncomingMessage(msg);
        }
      });
    } catch (err) {
      this.sock = null;
      this.setState({
        status: 'disconnected',
        qrDataUrl: null,
        lastError: `Falha ao iniciar conexão WhatsApp: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    }
  }

  async disconnect(clearSession = false): Promise<void> {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        if (clearSession) {
          await this.sock.logout();
        } else {
          this.sock.end(new Error('Desconectado pelo usuário'));
        }
      } catch {
        // Ignore socket shutdown errors
      }
      this.sock = null;
    }
    if (clearSession) {
      this.clearSessionFiles();
    }
    this.setState({
      status: 'disconnected',
      qrDataUrl: null,
      phoneNumber: null,
      pushName: null,
      lastError: null,
    });
  }

  private clearSessionFiles(): void {
    try {
      fs.rmSync(CONFIG.baileysAuthDir, { recursive: true, force: true });
      fs.mkdirSync(CONFIG.baileysAuthDir, { recursive: true });
    } catch {
      // ignore
    }
  }

  async sendText(
    jid: string,
    text: string,
    simulateTyping = false
  ): Promise<string | null> {
    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp não está conectado. Escaneie o QR Code primeiro.');
    }

    if (simulateTyping) {
      try {
        await this.sock.sendPresenceUpdate('composing', jid);
        await new Promise((r) => setTimeout(r, Math.min(2500, Math.max(800, text.length * 18))));
        await this.sock.sendPresenceUpdate('paused', jid);
      } catch {
        // Presence update is best-effort
      }
    }

    const sent = await this.sock.sendMessage(jid, { text });
    const waId = sent?.key?.id || null;
    if (waId) {
      this.sentIds.add(waId);
      setTimeout(() => this.sentIds.delete(waId), 60_000);
    }
    return waId;
  }

  async sendMedia(
    jid: string,
    media: ProductMedia,
    captionOverride?: string
  ): Promise<string | null> {
    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp não está conectado. Escaneie o QR Code primeiro.');
    }

    const filePath = path.join(CONFIG.mediaDir, media.filename);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Arquivo de mídia não encontrado: ${media.title}`);
    }

    const caption =
      captionOverride !== undefined ? captionOverride.trim() : media.caption.trim();

    const payload =
      media.kind === 'video'
        ? {
            video: { url: filePath },
            mimetype: media.mime_type || 'video/mp4',
            ...(caption ? { caption } : {}),
          }
        : {
            image: { url: filePath },
            mimetype: media.mime_type || 'image/jpeg',
            ...(caption ? { caption } : {}),
          };

    const sent = await this.sock.sendMessage(jid, payload);
    const waId = sent?.key?.id || null;
    if (waId) {
      this.sentIds.add(waId);
      setTimeout(() => this.sentIds.delete(waId), 60_000);
    }
    return waId;
  }

  private async handleIncomingMessage(msg: WAMessage): Promise<void> {
    const jid = msg.key.remoteJid;
    if (!jid) return;
    // Ignore groups, status broadcasts, newsletters
    if (
      jid.endsWith('@g.us') ||
      jid === 'status@broadcast' ||
      jid.endsWith('@newsletter')
    ) {
      return;
    }

    const waId = msg.key.id || null;
    if (waId && this.sentIds.has(waId)) {
      return; // Message sent by our own system
    }

    const text = extractTextFromMessage(msg).trim();
    if (!text) return;

    const fromMe = Boolean(msg.key.fromMe);
    const { lead } = upsertLeadByJid(jid, fromMe ? undefined : msg.pushName || undefined);

    // If the owner replied manually directly from their phone
    if (fromMe) {
      const saved = addMessage({
        lead_id: lead.id,
        sender: 'human',
        body: text,
        whatsapp_id: waId,
      });
      if (!saved) return;

      const settings = getSettings();
      let finalLead: Lead = saved.lead;
      if (settings.auto_pause_on_human_reply && !finalLead.ai_paused) {
        finalLead = updateLead(lead.id, { ai_paused: true }) || finalLead;
      }

      // Cancel any pending AI reply for this lead
      const pending = this.debounceTimers.get(lead.id);
      if (pending) {
        clearTimeout(pending);
        this.debounceTimers.delete(lead.id);
      }

      this.emit('message', { message: saved.message, lead: finalLead });
      return;
    }

    // Message from the lead
    const saved = addMessage({
      lead_id: lead.id,
      sender: 'lead',
      body: text,
      whatsapp_id: waId,
    });
    if (!saved) return;

    this.emit('message', { message: saved.message, lead: saved.lead });

    // Schedule AI response if enabled globally and not paused for this lead
    const settings = getSettings();
    if (!settings.ai_enabled || saved.lead.ai_paused) {
      return;
    }

    this.scheduleAIReply(saved.lead.id, settings.debounce_seconds);
  }

  private scheduleAIReply(leadId: number, debounceSeconds: number): void {
    const existingTimer = this.debounceTimers.get(leadId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.debounceTimers.delete(leadId);
      this.runAIReplyForLead(leadId).catch((err) => {
        console.error(`[AI] Erro ao responder lead #${leadId}:`, err);
        this.emit('ai_error', {
          leadId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, Math.max(0, debounceSeconds) * 1000);

    this.debounceTimers.set(leadId, timer);
  }

  private async runAIReplyForLead(leadId: number): Promise<void> {
    if (this.processingLeads.has(leadId)) return;
    this.processingLeads.add(leadId);

    try {
      const lead = findLeadById(leadId);
      const settings = getSettings();
      if (!lead || !settings.ai_enabled || lead.ai_paused) return;
      if (this.state.status !== 'connected') return;

      const history = listMessages(leadId, 20);
      if (history.length === 0) return;

      // Only respond if the latest message is from the lead
      const lastMsg = history[history.length - 1];
      if (lastMsg.sender !== 'lead') return;

      const { reply, requestHuman, mediaToSend } = await generateAIReply({
        history,
        leadName: lead.name,
      });

      // Re-check if human paused AI while LLM was generating
      const freshLead = findLeadById(leadId);
      if (!freshLead || freshLead.ai_paused || !getSettings().ai_enabled) return;

      if (reply) {
        const waId = await this.sendText(freshLead.jid, reply, true);
        const saved = addMessage({
          lead_id: leadId,
          sender: 'ai',
          body: reply,
          whatsapp_id: waId,
        });

        if (saved) {
          let updatedLead = saved.lead;
          if (requestHuman) {
            updatedLead = updateLead(leadId, { ai_paused: true }) || updatedLead;
          }
          this.emit('message', {
            message: saved.message as ChatMessage,
            lead: updatedLead,
          });
        }
      } else if (requestHuman) {
        updateLead(leadId, { ai_paused: true });
      }

      // Send any product demonstration images/videos requested by AI
      for (const media of mediaToSend) {
        const stillActive = findLeadById(leadId);
        if (!stillActive || stillActive.ai_paused || !getSettings().ai_enabled) break;
        await new Promise((r) => setTimeout(r, 900));
        try {
          const mediaWaId = await this.sendMedia(stillActive.jid, media);
          const savedMedia = addMessage({
            lead_id: leadId,
            sender: 'ai',
            body: media.caption || '',
            whatsapp_id: mediaWaId,
            media_id: media.id,
            media_kind: media.kind,
            media_url: media.url,
            media_title: media.title,
          });
          if (savedMedia) {
            this.emit('message', {
              message: savedMedia.message as ChatMessage,
              lead: savedMedia.lead,
            });
          }
        } catch (mediaErr) {
          console.error(`[AI] Falha ao enviar mídia #${media.id}:`, mediaErr);
        }
      }
    } finally {
      this.processingLeads.delete(leadId);
    }
  }
}

export const whatsappService = new WhatsAppService();
