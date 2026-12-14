import {
  getProductConfig,
  getSettings,
  listProductMedia,
} from '../db/database.js';
import type { ChatMessage, ProductConfig, ProductMedia } from '../types.js';

export function buildSystemPrompt(
  product: ProductConfig,
  leadName?: string,
  mediaList: ProductMedia[] = []
): string {
  const sections: string[] = [
    `Você é o assistente virtual de vendas no WhatsApp responsável por atender pessoas interessadas (muitas vindas de anúncios) de forma natural, prestativa e focada em tirar dúvidas e ajudar o cliente a comprar.`,
  ];

  if (leadName) {
    sections.push(`Nome do contato atual: ${leadName}`);
  }

  sections.push(`\n=== INFORMAÇÕES DO PRODUTO / OFERTA ===`);
  sections.push(
    `- Nome do Produto: ${product.product_name || '(Ainda não configurado)'}`
  );
  if (product.description) {
    sections.push(`- O que é / Descrição:\n${product.description}`);
  }
  if (product.price) {
    sections.push(`- Valor / Preço: ${product.price}`);
  }
  if (product.payment_methods) {
    sections.push(`- Formas de Pagamento: ${product.payment_methods}`);
  }
  if (product.payment_link) {
    sections.push(`- Link de Compra / Checkout: ${product.payment_link}`);
  }
  if (product.delivery_info) {
    sections.push(`- Como o cliente recebe (Entrega / Acesso):\n${product.delivery_info}`);
  }
  if (product.benefits) {
    sections.push(`- Benefícios e Diferenciais:\n${product.benefits}`);
  }
  if (product.faq) {
    sections.push(`- Dúvidas Frequentes e Objeções:\n${product.faq}`);
  }

  sections.push(`\n=== TOM DE VOZ E COMPORTAMENTO ===`);
  if (product.tone_of_voice) {
    sections.push(`- Tom de voz: ${product.tone_of_voice}`);
  }
  if (product.welcome_hint) {
    sections.push(`- Abordagem inicial (leads de anúncio): ${product.welcome_hint}`);
  }
  if (product.extra_rules) {
    sections.push(`- Regras obrigatórias:\n${product.extra_rules}`);
  }

  if (mediaList.length > 0) {
    sections.push(`\n=== IMAGENS E VÍDEOS DE DEMONSTRAÇÃO DISPONÍVEIS ===`);
    sections.push(
      `Você tem mídias reais do produto para mostrar ao cliente no WhatsApp!`
    );
    sections.push(
      `Sempre que fizer sentido mostrar o produto (ou conforme a regra "Quando enviar" abaixo), inclua a tag exata [ENVIAR_MIDIA:ID] no final da sua resposta. Não repita uma mídia que já foi enviada antes nesta conversa, a menos que o cliente peça novamente.`
    );
    for (const m of mediaList) {
      const tipo = m.kind === 'video' ? 'VÍDEO' : 'IMAGEM';
      const when = m.trigger_hint
        ? `Quando enviar: ${m.trigger_hint}`
        : 'Quando enviar: quando o cliente demonstrar interesse ou pedir para ver o produto por dentro';
      sections.push(`- ID ${m.id} (${tipo}): "${m.title}" — ${when}`);
    }
  }

  sections.push(`
=== DIRETRIZES DE WHATSAPP ===
- Escreva em português do Brasil natural, como uma conversa real de WhatsApp.
- Evite textões enormes: prefira parágrafos curtos e diretos (no máximo 2-4 parágrafos curtos por resposta).
- Não use markdown pesado (evite títulos com #, tabelas ou blocos de código). Use *negrito* moderadamente apenas quando ajudar a leitura no WhatsApp.
- Sempre termine conduzindo suavemente a conversa (tirando a próxima dúvida ou convidando para finalizar a compra quando o cliente demonstrar interesse).
- Se o cliente pedir explicitamente para falar com um atendente humano/pessoa real, responda educadamente que vai chamar um atendente humano para continuar por aqui e inclua a tag [CHAMAR_HUMANO] no final da sua resposta.`);

  return sections.join('\n');
}

export interface SimpleTurn {
  role: 'user' | 'assistant';
  content: string;
}

function messagesToTurns(messages: ChatMessage[]): SimpleTurn[] {
  const turns: SimpleTurn[] = [];
  for (const msg of messages) {
    const role: 'user' | 'assistant' = msg.sender === 'lead' ? 'user' : 'assistant';
    const mediaNote = msg.media_title
      ? ` [Mídia enviada anteriormente: "${msg.media_title}" (ID ${msg.media_id ?? ''})]`
      : '';
    const text = `${msg.body}${mediaNote}`.trim();
    if (!text) continue;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n${text}`;
    } else {
      turns.push({ role, content: text });
    }
  }
  return turns;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  attempts = 3
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i < attempts) {
        await new Promise((r) => setTimeout(r, 700 * i));
      }
    }
  }
  const e = lastErr as Error & { cause?: { code?: string; message?: string } };
  const detail = e?.cause?.code || e?.cause?.message || '';
  throw new Error(
    `Falha de conexão com a API de IA (${e?.message || 'fetch failed'}${
      detail ? ` — ${detail}` : ''
    }). Verifique sua internet e tente novamente.`
  );
}

async function callGemini(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  turns: SimpleTurn[];
}): Promise<string> {
  const modelName = params.model || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const contents = params.turns.map((t) => ({
    role: t.role === 'user' ? 'user' : 'model',
    parts: [{ text: t.content }],
  }));

  // Gemini requires at least one user turn
  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Olá!' }] });
  }

  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: params.systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 700,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini retornou resposta vazia.');
  }
  return text;
}

async function callGroq(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  turns: SimpleTurn[];
}): Promise<string> {
  const modelName = params.model || 'llama-3.3-70b-versatile';
  const res = await fetchWithRetry('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: modelName,
      temperature: 0.7,
      max_tokens: 700,
      messages: [
        { role: 'system', content: params.systemPrompt },
        ...params.turns.map((t) => ({ role: t.role, content: t.content })),
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq API (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('Groq retornou resposta vazia.');
  }
  return text;
}

export async function generateAIReply(params: {
  history: ChatMessage[] | SimpleTurn[];
  leadName?: string;
}): Promise<{
  reply: string;
  requestHuman: boolean;
  mediaToSend: ProductMedia[];
}> {
  const settings = getSettings();
  const product = getProductConfig();
  const mediaList = listProductMedia();
  const systemPrompt = buildSystemPrompt(product, params.leadName, mediaList);

  const turns: SimpleTurn[] =
    params.history.length > 0 && 'sender' in params.history[0]
      ? messagesToTurns(params.history as ChatMessage[])
      : (params.history as SimpleTurn[]);

  const recentTurns = turns.slice(-20);

  let rawReply: string;
  if (settings.ai_provider === 'groq') {
    if (!settings.groq_api_key && !settings.gemini_api_key) {
      throw new Error(
        'Chave da API Groq não configurada. Acesse Configurações para adicionar sua chave gratuita.'
      );
    }
    try {
      if (!settings.groq_api_key) throw new Error('Groq sem chave');
      rawReply = await callGroq({
        apiKey: settings.groq_api_key,
        model: settings.ai_model || 'llama-3.3-70b-versatile',
        systemPrompt,
        turns: recentTurns,
      });
    } catch (groqErr) {
      if (!settings.gemini_api_key) throw groqErr;
      console.warn('[AI] Groq falhou, usando fallback Gemini:', groqErr);
      rawReply = await callGemini({
        apiKey: settings.gemini_api_key,
        model: 'gemini-3.5-flash-lite',
        systemPrompt,
        turns: recentTurns,
      });
    }
  } else {
    if (!settings.gemini_api_key && !settings.groq_api_key) {
      throw new Error(
        'Chave da API Gemini não configurada. Acesse Configurações para adicionar sua chave gratuita do Google AI Studio.'
      );
    }
    try {
      if (!settings.gemini_api_key) throw new Error('Gemini sem chave');
      rawReply = await callGemini({
        apiKey: settings.gemini_api_key,
        model: settings.ai_model || 'gemini-3.5-flash-lite',
        systemPrompt,
        turns: recentTurns,
      });
    } catch (geminiErr) {
      if (!settings.groq_api_key) throw geminiErr;
      console.warn('[AI] Gemini falhou, usando fallback Groq:', geminiErr);
      rawReply = await callGroq({
        apiKey: settings.groq_api_key,
        model: 'llama-3.3-70b-versatile',
        systemPrompt,
        turns: recentTurns,
      });
    }
  }

  const requestHuman = rawReply.includes('[CHAMAR_HUMANO]');

  const mediaMap = new Map(mediaList.map((m) => [m.id, m]));
  const mediaToSend: ProductMedia[] = [];
  const seenIds = new Set<number>();
  const mediaRegex = /\[ENVIAR_MIDIA\s*:\s*(\d+)\]/gi;
  let match: RegExpExecArray | null;
  while ((match = mediaRegex.exec(rawReply)) !== null) {
    const id = Number(match[1]);
    if (!seenIds.has(id) && mediaMap.has(id) && mediaToSend.length < 3) {
      seenIds.add(id);
      mediaToSend.push(mediaMap.get(id)!);
    }
  }

  const cleanReply = rawReply
    .replace(/\[CHAMAR_HUMANO\]/g, '')
    .replace(/\[ENVIAR_MIDIA\s*:\s*\d+\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { reply: cleanReply, requestHuman, mediaToSend };
}

export async function generateRemarketingSuggestion(
  objective?: string
): Promise<string> {
  const settings = getSettings();
  const product = getProductConfig();
  const systemPrompt = `Você é especialista em copywriting humanizado para WhatsApp (remarketing sem parecer spam).
Produto: ${product.product_name || 'Produto não informado'}
Preço: ${product.price || 'Não informado'}
Benefícios: ${product.benefits || 'Não informado'}
Escreva UMA única mensagem curta e amigável de retomada de conversa para leads que pararam de responder no WhatsApp.
Use {nome} no lugar do nome da pessoa. Sem aspas ao redor, sem explicações extras — retorne somente o texto pronto da mensagem.`;

  const userPrompt =
    objective && objective.trim()
      ? `Objetivo deste remarketing: ${objective.trim()}`
      : `Crie uma mensagem simpática perguntando se ainda ficou alguma dúvida sobre o produto e oferecendo ajuda para concluir.`;

  const turns: SimpleTurn[] = [{ role: 'user', content: userPrompt }];

  if (settings.ai_provider === 'groq') {
    if (!settings.groq_api_key) {
      throw new Error('Configure sua chave da API Groq em Configurações.');
    }
    return callGroq({
      apiKey: settings.groq_api_key,
      model: settings.ai_model || 'llama-3.3-70b-versatile',
      systemPrompt,
      turns,
    });
  }

  if (!settings.gemini_api_key) {
    throw new Error('Configure sua chave da API Gemini em Configurações.');
  }
  return callGemini({
    apiKey: settings.gemini_api_key,
    model: settings.ai_model || 'gemini-3.5-flash-lite',
    systemPrompt,
    turns,
  });
}
