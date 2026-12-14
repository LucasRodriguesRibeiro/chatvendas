import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bot,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Megaphone,
  MessageSquare,
  Paperclip,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  api,
  formatPhone,
  formatRelativeTime,
  formatTime,
  mediaSrc,
} from '../lib/api';
import {
  STAGES,
  getStageMeta,
  type ChatMessage,
  type Lead,
  type LeadStage,
  type ProductMedia,
} from '../types';

interface ChatPageProps {
  leads: Lead[];
  selectedLeadId: number | null;
  onSelectLead: (id: number | null) => void;
  onLeadUpdated: (lead: Lead) => void;
  onLeadDeleted: (id: number) => void;
  onLeadCreated: (lead: Lead) => void;
  latestIncomingMessage: { message: ChatMessage; lead: Lead } | null;
  whatsappConnected: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type FilterMode = 'all' | 'ai' | 'human' | 'purchased' | 'not_purchased';

export function ChatPage({
  leads,
  selectedLeadId,
  onSelectLead,
  onLeadUpdated,
  onLeadDeleted,
  onLeadCreated,
  latestIncomingMessage,
  whatsappConnected,
  onNotify,
}: ChatPageProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  // CRM sidebar editable state
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSaleValue, setEditSaleValue] = useState('');
  const [savingCRM, setSavingCRM] = useState(false);

  // New lead modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [creatingLead, setCreatingLead] = useState(false);

  // Media picker for human send
  const [mediaList, setMediaList] = useState<ProductMedia[]>([]);
  const [showMediaPicker, setShowMediaPicker] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<ProductMedia[]>('/api/media')
      .then(setMediaList)
      .catch(() => {});
  }, []);

  const selectedLead = useMemo(
    () => leads.find((l) => l.id === selectedLeadId) || null,
    [leads, selectedLeadId]
  );

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (q) {
        const match =
          l.name.toLowerCase().includes(q) ||
          l.phone.includes(q) ||
          l.notes.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (filter === 'ai') return l.ai_paused === 0;
      if (filter === 'human') return l.ai_paused === 1;
      if (filter === 'purchased') return l.purchased === 1;
      if (filter === 'not_purchased') return l.purchased === 0;
      return true;
    });
  }, [leads, search, filter]);

  // Load messages when selecting a lead
  useEffect(() => {
    if (!selectedLeadId) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoadingMsgs(true);
    api<ChatMessage[]>(`/api/leads/${selectedLeadId}/messages`)
      .then((list) => {
        if (active) setMessages(list);
      })
      .catch((err) => onNotify(err.message, 'error'))
      .finally(() => {
        if (active) setLoadingMsgs(false);
      });

    // Mark as read if unread
    const lead = leads.find((l) => l.id === selectedLeadId);
    if (lead && lead.unread_count > 0) {
      api<Lead>(`/api/leads/${selectedLeadId}/read`, { method: 'POST' })
        .then(onLeadUpdated)
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [selectedLeadId]);

  // Sync CRM sidebar fields when selectedLead changes
  useEffect(() => {
    if (!selectedLead) return;
    setEditName(selectedLead.name);
    setEditNotes(selectedLead.notes);
    setEditSaleValue(
      selectedLead.sale_value != null ? String(selectedLead.sale_value) : ''
    );
  }, [selectedLead?.id, selectedLead?.name, selectedLead?.notes, selectedLead?.sale_value]);

  // Append live incoming message if it belongs to current conversation
  useEffect(() => {
    if (!latestIncomingMessage || !selectedLeadId) return;
    if (latestIncomingMessage.lead.id !== selectedLeadId) return;
    setMessages((prev) => {
      if (prev.some((m) => m.id === latestIncomingMessage.message.id)) {
        return prev;
      }
      return [...prev, latestIncomingMessage.message];
    });
    if (latestIncomingMessage.message.sender === 'lead') {
      api<Lead>(`/api/leads/${selectedLeadId}/read`, { method: 'POST' })
        .then(onLeadUpdated)
        .catch(() => {});
    }
  }, [latestIncomingMessage]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedLeadId]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!selectedLead || !draft.trim() || sending) return;
    setSending(true);
    try {
      const res = await api<{ message?: ChatMessage; lead: Lead }>(
        `/api/leads/${selectedLead.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body: draft.trim() }),
        }
      );
      setDraft('');
      onLeadUpdated(res.lead);
      if (res.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message!.id)
            ? prev
            : [...prev, res.message!]
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao enviar mensagem',
        'error'
      );
    } finally {
      setSending(false);
    }
  }

  async function handleSendMedia(media: ProductMedia) {
    if (!selectedLead || sending) return;
    setShowMediaPicker(false);
    setSending(true);
    try {
      const res = await api<{ message?: ChatMessage; lead: Lead }>(
        `/api/leads/${selectedLead.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            mediaId: media.id,
            body: draft.trim() || undefined,
          }),
        }
      );
      setDraft('');
      onLeadUpdated(res.lead);
      if (res.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message!.id)
            ? prev
            : [...prev, res.message!]
        );
      }
      onNotify(`Mídia "${media.title}" enviada!`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao enviar mídia',
        'error'
      );
    } finally {
      setSending(false);
    }
  }

  async function patchLead(patch: Record<string, unknown>, successMsg?: string) {
    if (!selectedLead) return;
    try {
      const updated = await api<Lead>(`/api/leads/${selectedLead.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onLeadUpdated(updated);
      if (successMsg) onNotify(successMsg, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao atualizar lead',
        'error'
      );
    }
  }

  async function handleSaveCRM() {
    if (!selectedLead) return;
    setSavingCRM(true);
    await patchLead(
      {
        name: editName,
        notes: editNotes,
        sale_value: editSaleValue.trim() === '' ? null : Number(editSaleValue),
      },
      'Dados do lead salvos!'
    );
    setSavingCRM(false);
  }

  async function handleDeleteLead() {
    if (!selectedLead) return;
    if (!window.confirm(`Remover "${selectedLead.name}" e todo o histórico dele?`)) {
      return;
    }
    try {
      await api(`/api/leads/${selectedLead.id}`, { method: 'DELETE' });
      onLeadDeleted(selectedLead.id);
      onSelectLead(null);
      onNotify('Lead removido.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao remover', 'error');
    }
  }

  async function handleCreateLead(e: FormEvent) {
    e.preventDefault();
    setCreatingLead(true);
    try {
      const lead = await api<Lead>('/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          phone: newPhone,
          source: 'Cadastro Manual',
        }),
      });
      onLeadCreated(lead);
      onSelectLead(lead.id);
      setShowNewModal(false);
      setNewName('');
      setNewPhone('');
      onNotify('Lead adicionado!', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar lead', 'error');
    } finally {
      setCreatingLead(false);
    }
  }

  return (
    <div className="h-[calc(100vh-3.5rem)] lg:h-screen flex overflow-hidden">
      {/* Left: Conversations list */}
      <div className="w-80 shrink-0 border-r border-slate-800 bg-slate-900/60 flex flex-col">
        <div className="p-3 border-b border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Conversas ({filteredLeads.length})</h2>
            <button
              onClick={() => setShowNewModal(true)}
              className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Novo
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome ou telefone..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg bg-slate-950 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {(
              [
                ['all', 'Todos'],
                ['ai', 'IA Ativa'],
                ['human', 'Humano'],
                ['purchased', 'Comprou'],
                ['not_purchased', 'Sem Compra'],
              ] as Array<[FilterMode, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className={`text-[11px] px-2 py-1 rounded-md font-medium transition cursor-pointer ${
                  filter === key
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
          {filteredLeads.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Nenhuma conversa encontrada. Quando leads chamarem no WhatsApp, aparecerão aqui automaticamente.
            </div>
          ) : (
            filteredLeads.map((lead) => {
              const isSelected = lead.id === selectedLeadId;
              const stageMeta = getStageMeta(lead.stage);
              return (
                <button
                  key={lead.id}
                  onClick={() => onSelectLead(lead.id)}
                  className={`w-full text-left p-3 transition cursor-pointer ${
                    isSelected ? 'bg-slate-800/90' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-white truncate">
                      {lead.name}
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatRelativeTime(lead.last_message_at || lead.created_at)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 truncate mt-0.5">
                    {lead.last_message_text || formatPhone(lead.phone)}
                  </p>

                  <div className="flex items-center justify-between gap-1 mt-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border ${stageMeta.badgeClass}`}
                      >
                        {stageMeta.label}
                      </span>
                      {lead.ai_paused === 1 ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Humano
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                          IA
                        </span>
                      )}
                    </div>
                    {lead.unread_count > 0 && (
                      <span className="min-w-5 h-5 px-1.5 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-bold flex items-center justify-center">
                        {lead.unread_count}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Center: Live Chat */}
      {selectedLead ? (
        <div className="flex-1 flex flex-col min-w-0 bg-slate-950">
          {/* Chat Header */}
          <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/80 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white truncate">{selectedLead.name}</h3>
                {selectedLead.purchased === 1 && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Comprou
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">{formatPhone(selectedLead.phone)}</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  patchLead(
                    { ai_paused: selectedLead.ai_paused === 0 },
                    selectedLead.ai_paused === 0
                      ? 'Atendimento humano ativado (IA pausada neste chat).'
                      : 'IA reativada neste chat!'
                  )
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
                  selectedLead.ai_paused === 1
                    ? 'bg-amber-500 text-slate-950 border-amber-400 hover:bg-amber-400'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
              >
                {selectedLead.ai_paused === 1 ? (
                  <>
                    <Bot className="w-3.5 h-3.5" /> Reativar IA
                  </>
                ) : (
                  <>
                    <UserCheck className="w-3.5 h-3.5" /> Assumir Humano
                  </>
                )}
              </button>

              <button
                onClick={() =>
                  patchLead(
                    { purchased: selectedLead.purchased === 0 },
                    selectedLead.purchased === 0
                      ? 'Venda marcada como Comprou!'
                      : 'Marcação de compra removida.'
                  )
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
                  selectedLead.purchased === 1
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                    : 'bg-emerald-500 text-slate-950 border-emerald-400 hover:bg-emerald-400'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {selectedLead.purchased === 1 ? 'Comprou ✓' : 'Marcar Comprou'}
              </button>
            </div>
          </div>

          {/* Human mode banner */}
          {selectedLead.ai_paused === 1 && (
            <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-200 flex items-center justify-between">
              <span>
                <strong>Modo Humano ativo:</strong> a IA está pausada para este contato. Você está atendendo diretamente.
              </span>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {loadingMsgs ? (
              <div className="text-center text-xs text-slate-500 py-8">
                Carregando mensagens...
              </div>
            ) : messages.length === 0 ? (
              <div className="text-center text-xs text-slate-500 py-10">
                Nenhuma mensagem ainda. Envie uma mensagem abaixo para iniciar a conversa.
              </div>
            ) : (
              messages.map((m) => {
                const isLead = m.sender === 'lead';
                const bubbleStyle = isLead
                  ? 'bg-slate-800 text-slate-100 rounded-tl-sm'
                  : m.sender === 'ai'
                  ? 'bg-emerald-900/60 border border-emerald-700/50 text-emerald-50 rounded-tr-sm'
                  : m.sender === 'remarketing'
                  ? 'bg-amber-900/50 border border-amber-700/50 text-amber-50 rounded-tr-sm'
                  : 'bg-sky-900/60 border border-sky-700/50 text-sky-50 rounded-tr-sm';

                return (
                  <div
                    key={m.id}
                    className={`flex ${isLead ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 shadow ${bubbleStyle}`}
                    >
                      {!isLead && (
                        <div className="text-[10px] font-semibold uppercase tracking-wide opacity-80 mb-1 flex items-center gap-1">
                          {m.sender === 'ai' && (
                            <>
                              <Bot className="w-3 h-3" /> Agente IA
                            </>
                          )}
                          {m.sender === 'human' && (
                            <>
                              <User className="w-3 h-3" /> Você (Humano)
                            </>
                          )}
                          {m.sender === 'remarketing' && (
                            <>
                              <Megaphone className="w-3 h-3" /> Remarketing
                            </>
                          )}
                        </div>
                      )}
                      {m.media_url && (
                        <div className="mb-2 rounded-xl overflow-hidden bg-black/50 border border-white/10">
                          {m.media_kind === 'video' ? (
                            <video
                              src={mediaSrc(m.media_url)}
                              controls
                              className="max-w-full max-h-64"
                            />
                          ) : (
                            <img
                              src={mediaSrc(m.media_url)}
                              alt={m.media_title || 'Imagem'}
                              className="max-w-full max-h-64 object-contain"
                            />
                          )}
                        </div>
                      )}
                      {m.body && (
                        <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                          {m.body}
                        </p>
                      )}
                      <div className="text-[10px] opacity-60 text-right mt-1">
                        {formatTime(m.created_at)}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          {/* Message input + Media picker */}
          <div className="relative border-t border-slate-800 bg-slate-900/80">
            {showMediaPicker && (
              <div className="absolute bottom-full left-3 mb-2 w-80 max-h-72 overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-3 z-30 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span>Enviar mídia de demonstração</span>
                  <button
                    type="button"
                    onClick={() => setShowMediaPicker(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {mediaList.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center">
                    Nenhuma mídia cadastrada. Adicione imagens ou vídeos na aba <strong>Produto & IA</strong>.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {mediaList.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSendMedia(item)}
                        className="w-full text-left p-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 flex items-center gap-2.5 transition cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                          {item.kind === 'video' ? (
                            <Film className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <img
                              src={mediaSrc(item.url)}
                              alt={item.title}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {item.title}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {item.kind === 'video' ? 'Vídeo' : 'Imagem'}
                            {item.caption ? ` • ${item.caption}` : ''}
                          </div>
                        </div>
                        <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="p-3 flex items-center gap-2"
            >
              <button
                type="button"
                disabled={!whatsappConnected || sending}
                onClick={() => {
                  api<ProductMedia[]>('/api/media')
                    .then(setMediaList)
                    .catch(() => {});
                  setShowMediaPicker((v) => !v);
                }}
                title="Enviar imagem ou vídeo de demonstração"
                className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 transition cursor-pointer"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  whatsappConnected
                    ? 'Digite sua resposta humanizada... (envia direto no WhatsApp)'
                    : 'Conecte o WhatsApp em Configurações para enviar mensagens'
                }
                disabled={!whatsappConnected || sending}
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!whatsappConnected || !draft.trim() || sending}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-sm flex items-center gap-1.5 transition cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Enviar
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-500 p-6">
          <MessageSquare className="w-12 h-12 mb-3 opacity-30" />
          <p className="text-sm font-medium text-slate-400">
            Selecione uma conversa ao lado
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Acompanhe a IA respondendo, assuma de forma humanizada ou marque quem comprou.
          </p>
        </div>
      )}

      {/* Right: Lead CRM details */}
      {selectedLead && (
        <div className="hidden xl:flex w-72 shrink-0 border-l border-slate-800 bg-slate-900/60 flex-col p-4 overflow-y-auto space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Ficha do Lead (CRM)
          </h4>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Nome</label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Etapa do Funil
            </label>
            <select
              value={selectedLead.stage}
              onChange={(e) =>
                patchLead(
                  { stage: e.target.value as LeadStage },
                  'Etapa atualizada!'
                )
              }
              className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            >
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Valor da Venda (R$) — opcional
            </label>
            <input
              type="number"
              step="0.01"
              value={editSaleValue}
              onChange={(e) => setEditSaleValue(e.target.value)}
              placeholder="Ex.: 97.00"
              className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Anotações manuais
            </label>
            <textarea
              rows={5}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Ex.: Pediu link do Pix, ficou de pagar sexta-feira..."
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-950 border border-slate-800 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 resize-none"
            />
          </div>

          <button
            onClick={handleSaveCRM}
            disabled={savingCRM}
            className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingCRM ? 'Salvando...' : 'Salvar Ficha'}
          </button>

          <div className="pt-3 border-t border-slate-800 space-y-1.5 text-[11px] text-slate-400">
            <div>Origem: {selectedLead.source}</div>
            <div>
              Última msg do cliente:{' '}
              {formatRelativeTime(selectedLead.last_lead_message_at)}
            </div>
            {selectedLead.purchased_at && (
              <div className="text-emerald-400">
                Comprou em:{' '}
                {new Date(selectedLead.purchased_at).toLocaleDateString('pt-BR')}
              </div>
            )}
          </div>

          <button
            onClick={handleDeleteLead}
            className="mt-auto w-full py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Excluir Lead
          </button>
        </div>
      )}

      {/* New Lead Modal */}
      {showNewModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white">Adicionar Lead Manual</h3>
              <button
                onClick={() => setShowNewModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateLead} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nome</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex.: João Silva"
                  required
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  WhatsApp com DDI + DDD (somente números)
                </label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="Ex.: 5511999998888"
                  required
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 text-xs rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingLead}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer"
                >
                  {creatingLead ? 'Salvando...' : 'Adicionar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
