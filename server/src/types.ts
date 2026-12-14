export type LeadStage =
  | 'new'
  | 'talking'
  | 'interested'
  | 'no_reply'
  | 'purchased'
  | 'lost';

export type MessageSender = 'lead' | 'ai' | 'human' | 'remarketing';

export type AIProvider = 'gemini' | 'groq';

export interface ProductConfig {
  id: number;
  product_name: string;
  description: string;
  price: string;
  payment_methods: string;
  payment_link: string;
  delivery_info: string;
  benefits: string;
  faq: string;
  tone_of_voice: string;
  extra_rules: string;
  welcome_hint: string;
  updated_at: string;
}

export interface AppSettings {
  ai_enabled: boolean;
  ai_provider: AIProvider;
  ai_model: string;
  gemini_api_key: string;
  groq_api_key: string;
  debounce_seconds: number;
  auto_pause_on_human_reply: boolean;
  remarketing_min_delay_sec: number;
  remarketing_max_delay_sec: number;
}

export interface Lead {
  id: number;
  jid: string;
  phone: string;
  name: string;
  stage: LeadStage;
  purchased: number;
  purchased_at: string | null;
  sale_value: number | null;
  ai_paused: number;
  notes: string;
  source: string;
  unread_count: number;
  last_message_text: string;
  last_message_sender: MessageSender;
  last_message_at: string | null;
  last_lead_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export type MediaKind = 'image' | 'video';

export interface ProductMedia {
  id: number;
  title: string;
  kind: MediaKind;
  mime_type: string;
  filename: string;
  original_name: string;
  size_bytes: number;
  caption: string;
  trigger_hint: string;
  url: string;
  created_at: string;
}

export interface ChatMessage {
  id: number;
  lead_id: number;
  whatsapp_id: string | null;
  sender: MessageSender;
  body: string;
  media_id: number | null;
  media_kind: MediaKind | null;
  media_url: string | null;
  media_title: string | null;
  created_at: string;
}

export interface RemarketingCampaign {
  id: number;
  message_template: string;
  media_id: number | null;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  total_count: number;
  sent_count: number;
  failed_count: number;
  min_delay_sec: number;
  max_delay_sec: number;
  created_at: string;
  finished_at: string | null;
}

export interface RemarketingItem {
  id: number;
  campaign_id: number;
  lead_id: number;
  lead_name?: string;
  lead_phone?: string;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  rendered_message: string;
  error: string | null;
  sent_at: string | null;
}

export interface WhatsAppState {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected';
  qrDataUrl: string | null;
  phoneNumber: string | null;
  pushName: string | null;
  lastError: string | null;
}
