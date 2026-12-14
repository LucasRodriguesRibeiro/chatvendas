import { DatabaseSync } from 'node:sqlite';
import { CONFIG } from '../config.js';
import type {
  AIProvider,
  AppSettings,
  ChatMessage,
  Lead,
  LeadStage,
  MediaKind,
  MessageSender,
  ProductConfig,
  ProductMedia,
  RemarketingCampaign,
  RemarketingItem,
} from '../types.js';

export const db = new DatabaseSync(CONFIG.dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      product_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      price TEXT NOT NULL DEFAULT '',
      payment_methods TEXT NOT NULL DEFAULT '',
      payment_link TEXT NOT NULL DEFAULT '',
      delivery_info TEXT NOT NULL DEFAULT '',
      benefits TEXT NOT NULL DEFAULT '',
      faq TEXT NOT NULL DEFAULT '',
      tone_of_voice TEXT NOT NULL DEFAULT 'Amigável, consultivo, natural e direto (como um vendedor humano no WhatsApp)',
      extra_rules TEXT NOT NULL DEFAULT 'Nunca invente informações ou descontos que não estejam configurados. Responda em mensagens curtas e fáceis de ler no WhatsApp. Se o cliente pedir explicitamente para falar com uma pessoa, diga que já vai chamar um atendente humano.',
      welcome_hint TEXT NOT NULL DEFAULT 'Cumprimente de forma calorosa, confirme o interesse no produto do anúncio e pergunte qual a principal dúvida ou objetivo da pessoa.',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jid TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL,
      name TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'new',
      purchased INTEGER NOT NULL DEFAULT 0,
      purchased_at TEXT,
      sale_value REAL,
      ai_paused INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'Anúncio / WhatsApp',
      unread_count INTEGER NOT NULL DEFAULT 0,
      last_message_text TEXT NOT NULL DEFAULT '',
      last_message_sender TEXT NOT NULL DEFAULT 'lead',
      last_message_at TEXT,
      last_lead_message_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      whatsapp_id TEXT UNIQUE,
      sender TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_lead_id ON messages(lead_id);
    CREATE INDEX IF NOT EXISTS idx_leads_last_message_at ON leads(last_message_at DESC);

    CREATE TABLE IF NOT EXISTS remarketing_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_template TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      total_count INTEGER NOT NULL,
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      min_delay_sec INTEGER NOT NULL DEFAULT 10,
      max_delay_sec INTEGER NOT NULL DEFAULT 20,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS remarketing_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL REFERENCES remarketing_campaigns(id) ON DELETE CASCADE,
      lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',
      rendered_message TEXT NOT NULL,
      error TEXT,
      sent_at TEXT
    );

    CREATE TABLE IF NOT EXISTS product_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      trigger_hint TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe schema migrations for existing databases
  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
      name: string;
    }>;
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
    }
  };

  ensureColumn('messages', 'media_id', 'INTEGER');
  ensureColumn('messages', 'media_kind', 'TEXT');
  ensureColumn('messages', 'media_url', 'TEXT');
  ensureColumn('messages', 'media_title', 'TEXT');
  ensureColumn('remarketing_campaigns', 'media_id', 'INTEGER');

  const now = new Date().toISOString();

  // Seed product_config row
  db.prepare(
    `INSERT OR IGNORE INTO product_config (id, updated_at) VALUES (1, ?)`
  ).run(now);

  // Seed default settings
  const defaults: Record<string, string> = {
    ai_enabled: 'true',
    ai_provider: 'gemini',
    ai_model: 'gemini-3.5-flash-lite',
    gemini_api_key: CONFIG.defaultGeminiKey,
    groq_api_key: CONFIG.defaultGroqKey,
    debounce_seconds: '4',
    auto_pause_on_human_reply: 'true',
    remarketing_min_delay_sec: '10',
    remarketing_max_delay_sec: '20',
  };

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`
  );
  for (const [k, v] of Object.entries(defaults)) {
    insertSetting.run(k, v);
  }
}

// --- Settings helpers ---
export function getSettingRaw(key: string): string | null {
  const row = db
    .prepare(`SELECT value FROM settings WHERE key = ?`)
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSettingRaw(key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function getSettings(): AppSettings {
  const rows = db.prepare(`SELECT key, value FROM settings`).all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    ai_enabled: map.get('ai_enabled') !== 'false',
    ai_provider: (map.get('ai_provider') as AIProvider) || 'gemini',
    ai_model: map.get('ai_model') || 'gemini-3.5-flash-lite',
    gemini_api_key: map.get('gemini_api_key') || CONFIG.defaultGeminiKey || '',
    groq_api_key: map.get('groq_api_key') || CONFIG.defaultGroqKey || '',
    debounce_seconds: Math.max(0, Number(map.get('debounce_seconds') ?? 4)),
    auto_pause_on_human_reply: map.get('auto_pause_on_human_reply') !== 'false',
    remarketing_min_delay_sec: Math.max(3, Number(map.get('remarketing_min_delay_sec') ?? 10)),
    remarketing_max_delay_sec: Math.max(5, Number(map.get('remarketing_max_delay_sec') ?? 20)),
  };
}

export function updateSettings(partial: Partial<AppSettings>): AppSettings {
  if (partial.ai_enabled !== undefined) {
    setSettingRaw('ai_enabled', String(partial.ai_enabled));
  }
  if (partial.ai_provider !== undefined) {
    setSettingRaw('ai_provider', partial.ai_provider);
  }
  if (partial.ai_model !== undefined) {
    setSettingRaw('ai_model', partial.ai_model.trim());
  }
  if (partial.gemini_api_key !== undefined) {
    setSettingRaw('gemini_api_key', partial.gemini_api_key.trim());
  }
  if (partial.groq_api_key !== undefined) {
    setSettingRaw('groq_api_key', partial.groq_api_key.trim());
  }
  if (partial.debounce_seconds !== undefined) {
    setSettingRaw('debounce_seconds', String(Math.max(0, Math.min(30, Number(partial.debounce_seconds)))));
  }
  if (partial.auto_pause_on_human_reply !== undefined) {
    setSettingRaw('auto_pause_on_human_reply', String(partial.auto_pause_on_human_reply));
  }
  if (partial.remarketing_min_delay_sec !== undefined) {
    setSettingRaw('remarketing_min_delay_sec', String(Math.max(3, Number(partial.remarketing_min_delay_sec))));
  }
  if (partial.remarketing_max_delay_sec !== undefined) {
    setSettingRaw('remarketing_max_delay_sec', String(Math.max(5, Number(partial.remarketing_max_delay_sec))));
  }
  return getSettings();
}

// --- Product Config ---
export function getProductConfig(): ProductConfig {
  return db
    .prepare(`SELECT * FROM product_config WHERE id = 1`)
    .get() as unknown as ProductConfig;
}

export function updateProductConfig(
  data: Partial<Omit<ProductConfig, 'id' | 'updated_at'>>
): ProductConfig {
  const current = getProductConfig();
  const updatedAt = new Date().toISOString();
  db.prepare(`
    UPDATE product_config
    SET product_name = ?,
        description = ?,
        price = ?,
        payment_methods = ?,
        payment_link = ?,
        delivery_info = ?,
        benefits = ?,
        faq = ?,
        tone_of_voice = ?,
        extra_rules = ?,
        welcome_hint = ?,
        updated_at = ?
    WHERE id = 1
  `).run(
    data.product_name ?? current.product_name,
    data.description ?? current.description,
    data.price ?? current.price,
    data.payment_methods ?? current.payment_methods,
    data.payment_link ?? current.payment_link,
    data.delivery_info ?? current.delivery_info,
    data.benefits ?? current.benefits,
    data.faq ?? current.faq,
    data.tone_of_voice ?? current.tone_of_voice,
    data.extra_rules ?? current.extra_rules,
    data.welcome_hint ?? current.welcome_hint,
    updatedAt
  );
  return getProductConfig();
}

// --- Leads ---
export function normalizePhoneFromJid(jid: string): string {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function findLeadByJid(jid: string): Lead | undefined {
  return db.prepare(`SELECT * FROM leads WHERE jid = ?`).get(jid) as
    | Lead
    | undefined;
}

export function findLeadById(id: number): Lead | undefined {
  return db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) as
    | Lead
    | undefined;
}

export function upsertLeadByJid(
  jid: string,
  name?: string,
  source = 'Anúncio / WhatsApp'
): { lead: Lead; created: boolean } {
  const existing = findLeadByJid(jid);
  const now = new Date().toISOString();
  if (existing) {
    if (name && name.trim() && (existing.name === existing.phone || !existing.name)) {
      db.prepare(`UPDATE leads SET name = ?, updated_at = ? WHERE id = ?`).run(
        name.trim(),
        now,
        existing.id
      );
      return { lead: findLeadById(existing.id)!, created: false };
    }
    return { lead: existing, created: false };
  }

  const phone = normalizePhoneFromJid(jid);
  const displayName = name && name.trim() ? name.trim() : phone;
  const info = db
    .prepare(
      `INSERT INTO leads (jid, phone, name, stage, source, created_at, updated_at)
       VALUES (?, ?, ?, 'new', ?, ?, ?)`
    )
    .run(jid, phone, displayName, source, now, now);

  return {
    lead: findLeadById(Number(info.lastInsertRowid))!,
    created: true,
  };
}

export function listLeads(filters?: {
  search?: string;
  stage?: string;
  purchased?: string;
  ai_paused?: string;
  inactive_hours?: number;
}): Lead[] {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    where.push(`(LOWER(name) LIKE ? OR phone LIKE ? OR LOWER(notes) LIKE ?)`);
    params.push(q, q, q);
  }
  if (filters?.stage && filters.stage !== 'all') {
    where.push(`stage = ?`);
    params.push(filters.stage);
  }
  if (filters?.purchased === 'true' || filters?.purchased === '1') {
    where.push(`purchased = 1`);
  } else if (filters?.purchased === 'false' || filters?.purchased === '0') {
    where.push(`purchased = 0`);
  }
  if (filters?.ai_paused === 'true' || filters?.ai_paused === '1') {
    where.push(`ai_paused = 1`);
  } else if (filters?.ai_paused === 'false' || filters?.ai_paused === '0') {
    where.push(`ai_paused = 0`);
  }
  if (filters?.inactive_hours && filters.inactive_hours > 0) {
    const cutoff = new Date(
      Date.now() - filters.inactive_hours * 3600 * 1000
    ).toISOString();
    where.push(`(last_lead_message_at IS NULL OR last_lead_message_at <= ?)`);
    params.push(cutoff);
  }

  const sql = `
    SELECT * FROM leads
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY COALESCE(last_message_at, created_at) DESC
  `;

  return db.prepare(sql).all(...params) as unknown as Lead[];
}

export function updateLead(
  id: number,
  patch: Partial<{
    name: string;
    stage: LeadStage;
    purchased: boolean;
    sale_value: number | null;
    ai_paused: boolean;
    notes: string;
    source: string;
    unread_count: number;
  }>
): Lead | undefined {
  const existing = findLeadById(id);
  if (!existing) return undefined;

  const now = new Date().toISOString();
  let purchased = existing.purchased;
  let purchasedAt = existing.purchased_at;
  let stage: LeadStage = patch.stage ?? existing.stage;

  if (patch.purchased !== undefined) {
    purchased = patch.purchased ? 1 : 0;
    if (patch.purchased) {
      purchasedAt = existing.purchased_at || now;
      if (patch.stage === undefined) stage = 'purchased';
    } else {
      purchasedAt = null;
      if (patch.stage === undefined && stage === 'purchased') {
        stage = 'talking';
      }
    }
  } else if (patch.stage === 'purchased' && !existing.purchased) {
    purchased = 1;
    purchasedAt = now;
  }

  const aiPaused =
    patch.ai_paused !== undefined ? (patch.ai_paused ? 1 : 0) : existing.ai_paused;
  const saleValue =
    patch.sale_value !== undefined ? patch.sale_value : existing.sale_value;

  db.prepare(`
    UPDATE leads
    SET name = ?,
        stage = ?,
        purchased = ?,
        purchased_at = ?,
        sale_value = ?,
        ai_paused = ?,
        notes = ?,
        source = ?,
        unread_count = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    patch.name !== undefined ? patch.name.trim() || existing.phone : existing.name,
    stage,
    purchased,
    purchasedAt,
    saleValue,
    aiPaused,
    patch.notes ?? existing.notes,
    patch.source ?? existing.source,
    patch.unread_count ?? existing.unread_count,
    now,
    id
  );

  return findLeadById(id);
}

export function deleteLead(id: number): boolean {
  const res = db.prepare(`DELETE FROM leads WHERE id = ?`).run(id);
  return Number(res.changes) > 0;
}

// --- Messages ---
export function addMessage(params: {
  lead_id: number;
  sender: MessageSender;
  body: string;
  whatsapp_id?: string | null;
  media_id?: number | null;
  media_kind?: MediaKind | null;
  media_url?: string | null;
  media_title?: string | null;
}): { message: ChatMessage; lead: Lead } | null {
  const now = new Date().toISOString();

  if (params.whatsapp_id) {
    const dup = db
      .prepare(`SELECT id FROM messages WHERE whatsapp_id = ?`)
      .get(params.whatsapp_id) as { id: number } | undefined;
    if (dup) return null;
  }

  const info = db
    .prepare(
      `INSERT INTO messages (lead_id, whatsapp_id, sender, body, media_id, media_kind, media_url, media_title, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.lead_id,
      params.whatsapp_id || null,
      params.sender,
      params.body,
      params.media_id ?? null,
      params.media_kind ?? null,
      params.media_url ?? null,
      params.media_title ?? null,
      now
    );

  const lead = findLeadById(params.lead_id)!;
  const nextStage: LeadStage =
    lead.stage === 'new' && (params.sender === 'ai' || params.sender === 'human')
      ? 'talking'
      : lead.stage === 'no_reply' && params.sender === 'lead'
      ? 'talking'
      : lead.stage;

  const unreadIncrement = params.sender === 'lead' ? 1 : 0;
  const lastLeadAt =
    params.sender === 'lead' ? now : lead.last_lead_message_at;

  const previewText = params.body.trim()
    ? params.body.slice(0, 300)
    : params.media_kind === 'video'
    ? `[Vídeo] ${params.media_title || ''}`.trim()
    : params.media_kind === 'image'
    ? `[Imagem] ${params.media_title || ''}`.trim()
    : '';

  db.prepare(`
    UPDATE leads
    SET stage = ?,
        last_message_text = ?,
        last_message_sender = ?,
        last_message_at = ?,
        last_lead_message_at = ?,
        unread_count = unread_count + ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    nextStage,
    previewText,
    params.sender,
    now,
    lastLeadAt,
    unreadIncrement,
    now,
    params.lead_id
  );

  const message = db
    .prepare(`SELECT * FROM messages WHERE id = ?`)
    .get(Number(info.lastInsertRowid)) as unknown as ChatMessage;
  const updatedLead = findLeadById(params.lead_id)!;

  return { message, lead: updatedLead };
}

export function listMessages(leadId: number, limit = 100): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT * FROM messages WHERE lead_id = ? ORDER BY id DESC LIMIT ?
       ) ORDER BY id ASC`
    )
    .all(leadId, limit) as unknown as ChatMessage[];
  return rows;
}

export function getDashboardMetrics() {
  const totalLeads = (
    db.prepare(`SELECT COUNT(*) as c FROM leads`).get() as { c: number }
  ).c;
  const purchasedLeads = (
    db.prepare(`SELECT COUNT(*) as c FROM leads WHERE purchased = 1`).get() as {
      c: number;
    }
  ).c;
  const humanModeLeads = (
    db.prepare(`SELECT COUNT(*) as c FROM leads WHERE ai_paused = 1`).get() as {
      c: number;
    }
  ).c;
  const unreadLeads = (
    db
      .prepare(`SELECT COUNT(*) as c FROM leads WHERE unread_count > 0`)
      .get() as { c: number }
  ).c;
  const totalRevenue = (
    db
      .prepare(
        `SELECT COALESCE(SUM(sale_value), 0) as s FROM leads WHERE purchased = 1`
      )
      .get() as { s: number }
  ).s;

  const cutoff24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const inactiveNonBuyers = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM leads
         WHERE purchased = 0
           AND stage != 'lost'
           AND (last_lead_message_at IS NOT NULL AND last_lead_message_at <= ?)`
      )
      .get(cutoff24h) as { c: number }
  ).c;

  const byStage = db
    .prepare(`SELECT stage, COUNT(*) as count FROM leads GROUP BY stage`)
    .all() as Array<{ stage: string; count: number }>;

  const totalMessages = (
    db.prepare(`SELECT COUNT(*) as c FROM messages`).get() as { c: number }
  ).c;

  return {
    totalLeads,
    purchasedLeads,
    humanModeLeads,
    unreadLeads,
    totalRevenue,
    inactiveNonBuyers,
    totalMessages,
    conversionRate:
      totalLeads > 0 ? Number(((purchasedLeads / totalLeads) * 100).toFixed(1)) : 0,
    byStage,
  };
}

// --- Remarketing ---
export function createRemarketingCampaign(params: {
  message_template: string;
  media_id?: number | null;
  min_delay_sec: number;
  max_delay_sec: number;
  items: Array<{ lead_id: number; rendered_message: string }>;
}): RemarketingCampaign {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO remarketing_campaigns
       (message_template, media_id, status, total_count, min_delay_sec, max_delay_sec, created_at)
       VALUES (?, ?, 'running', ?, ?, ?, ?)`
    )
    .run(
      params.message_template,
      params.media_id ?? null,
      params.items.length,
      params.min_delay_sec,
      params.max_delay_sec,
      now
    );

  const campaignId = Number(info.lastInsertRowid);
  const insertItem = db.prepare(
    `INSERT INTO remarketing_items (campaign_id, lead_id, status, rendered_message)
     VALUES (?, ?, 'pending', ?)`
  );
  for (const item of params.items) {
    insertItem.run(campaignId, item.lead_id, item.rendered_message);
  }

  return getRemarketingCampaign(campaignId)!;
}

// --- Product Media ---
function mapProductMediaRow(row: Record<string, unknown>): ProductMedia {
  const filename = String(row.filename);
  return {
    id: Number(row.id),
    title: String(row.title),
    kind: row.kind as MediaKind,
    mime_type: String(row.mime_type),
    filename,
    original_name: String(row.original_name),
    size_bytes: Number(row.size_bytes),
    caption: String(row.caption || ''),
    trigger_hint: String(row.trigger_hint || ''),
    url: `/api/media/file/${encodeURIComponent(filename)}`,
    created_at: String(row.created_at),
  };
}

export function listProductMedia(): ProductMedia[] {
  const rows = db
    .prepare(`SELECT * FROM product_media ORDER BY id DESC`)
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapProductMediaRow);
}

export function findProductMediaById(id: number): ProductMedia | undefined {
  const row = db
    .prepare(`SELECT * FROM product_media WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapProductMediaRow(row) : undefined;
}

export function createProductMedia(params: {
  title: string;
  kind: MediaKind;
  mime_type: string;
  filename: string;
  original_name: string;
  size_bytes: number;
  caption?: string;
  trigger_hint?: string;
}): ProductMedia {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO product_media
       (title, kind, mime_type, filename, original_name, size_bytes, caption, trigger_hint, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.title.trim(),
      params.kind,
      params.mime_type,
      params.filename,
      params.original_name,
      params.size_bytes,
      (params.caption || '').trim(),
      (params.trigger_hint || '').trim(),
      now
    );

  return findProductMediaById(Number(info.lastInsertRowid))!;
}

export function updateProductMedia(
  id: number,
  patch: Partial<{ title: string; caption: string; trigger_hint: string }>
): ProductMedia | undefined {
  const existing = findProductMediaById(id);
  if (!existing) return undefined;
  db.prepare(
    `UPDATE product_media SET title = ?, caption = ?, trigger_hint = ? WHERE id = ?`
  ).run(
    patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
    patch.caption !== undefined ? patch.caption.trim() : existing.caption,
    patch.trigger_hint !== undefined ? patch.trigger_hint.trim() : existing.trigger_hint,
    id
  );
  return findProductMediaById(id);
}

export function deleteProductMedia(id: number): ProductMedia | undefined {
  const existing = findProductMediaById(id);
  if (!existing) return undefined;
  db.prepare(`DELETE FROM product_media WHERE id = ?`).run(id);
  return existing;
}

export function getRemarketingCampaign(
  id: number
): RemarketingCampaign | undefined {
  return db
    .prepare(`SELECT * FROM remarketing_campaigns WHERE id = ?`)
    .get(id) as RemarketingCampaign | undefined;
}

export function listRemarketingCampaigns(limit = 20): RemarketingCampaign[] {
  return db
    .prepare(`SELECT * FROM remarketing_campaigns ORDER BY id DESC LIMIT ?`)
    .all(limit) as unknown as RemarketingCampaign[];
}

export function listRemarketingItems(campaignId: number): RemarketingItem[] {
  return db
    .prepare(
      `SELECT ri.*, l.name as lead_name, l.phone as lead_phone
       FROM remarketing_items ri
       LEFT JOIN leads l ON l.id = ri.lead_id
       WHERE ri.campaign_id = ?
       ORDER BY ri.id ASC`
    )
    .all(campaignId) as unknown as RemarketingItem[];
}

export function updateRemarketingItem(
  itemId: number,
  status: 'sent' | 'failed' | 'skipped',
  error?: string | null
): void {
  const now = status === 'sent' ? new Date().toISOString() : null;
  db.prepare(
    `UPDATE remarketing_items SET status = ?, error = ?, sent_at = ? WHERE id = ?`
  ).run(status, error || null, now, itemId);
}

export function updateRemarketingCampaignStats(
  campaignId: number,
  patch: Partial<{
    status: 'running' | 'completed' | 'cancelled' | 'failed';
    sent_count: number;
    failed_count: number;
    finished_at: string | null;
  }>
): RemarketingCampaign | undefined {
  const current = getRemarketingCampaign(campaignId);
  if (!current) return undefined;

  db.prepare(
    `UPDATE remarketing_campaigns
     SET status = ?, sent_count = ?, failed_count = ?, finished_at = ?
     WHERE id = ?`
  ).run(
    patch.status ?? current.status,
    patch.sent_count ?? current.sent_count,
    patch.failed_count ?? current.failed_count,
    patch.finished_at !== undefined ? patch.finished_at : current.finished_at,
    campaignId
  );

  return getRemarketingCampaign(campaignId);
}
