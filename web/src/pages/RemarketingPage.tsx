import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Megaphone,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import { api, formatPhone, formatRelativeTime, mediaSrc } from '../lib/api';
import {
  STAGES,
  getStageMeta,
  type Lead,
  type ProductMedia,
  type RemarketingCampaign,
  type RemarketingItem,
} from '../types';

interface RemarketingPageProps {
  leads: Lead[];
  whatsappConnected: boolean;
  liveCampaignUpdate: {
    campaign: RemarketingCampaign;
    items: RemarketingItem[];
  } | null;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function RemarketingPage({
  leads,
  whatsappConnected,
  liveCampaignUpdate,
  onNotify,
}: RemarketingPageProps) {
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [inactiveHours, setInactiveHours] = useState<number>(0);
  const [hidePurchased, setHidePurchased] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [messageTemplate, setMessageTemplate] = useState(
    'Oi {nome}, tudo bem? Vi que conversamos mais cedo e queria saber se ainda ficou alguma dúvida sobre o produto. Posso te ajudar?'
  );
  const [minDelaySec, setMinDelaySec] = useState<number>(10);
  const [maxDelaySec, setMaxDelaySec] = useState<number>(20);
  const [mediaList, setMediaList] = useState<ProductMedia[]>([]);
  const [selectedMediaId, setSelectedMediaId] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  const [campaigns, setCampaigns] = useState<RemarketingCampaign[]>([]);
  const [activeDetails, setActiveDetails] = useState<{
    campaign: RemarketingCampaign;
    items: RemarketingItem[];
  } | null>(null);

  useEffect(() => {
    loadCampaigns();
    api<ProductMedia[]>('/api/media')
      .then(setMediaList)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!liveCampaignUpdate) return;
    setActiveDetails(liveCampaignUpdate);
    setCampaigns((prev) => {
      const exists = prev.some((c) => c.id === liveCampaignUpdate.campaign.id);
      if (exists) {
        return prev.map((c) =>
          c.id === liveCampaignUpdate.campaign.id ? liveCampaignUpdate.campaign : c
        );
      }
      return [liveCampaignUpdate.campaign, ...prev];
    });
  }, [liveCampaignUpdate]);

  async function loadCampaigns() {
    try {
      const res = await api<{
        activeCampaignId: number | null;
        campaigns: RemarketingCampaign[];
      }>('/api/remarketing/campaigns');
      setCampaigns(res.campaigns);
      if (res.activeCampaignId) {
        const detail = await api<{
          campaign: RemarketingCampaign;
          items: RemarketingItem[];
        }>(`/api/remarketing/campaigns/${res.activeCampaignId}`);
        setActiveDetails(detail);
      }
    } catch {
      // ignore
    }
  }

  const eligibleLeads = useMemo(() => {
    const cutoff =
      inactiveHours > 0 ? Date.now() - inactiveHours * 3600 * 1000 : null;
    return leads.filter((l) => {
      if (hidePurchased && l.purchased === 1) return false;
      if (stageFilter !== 'all' && l.stage !== stageFilter) return false;
      if (cutoff !== null) {
        const ref = l.last_lead_message_at || l.created_at;
        if (new Date(ref).getTime() > cutoff) return false;
      }
      return true;
    });
  }, [leads, stageFilter, inactiveHours, hidePurchased]);

  function toggleId(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleAllFiltered() {
    const filteredIds = eligibleLeads.map((l) => l.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredIds])));
    }
  }

  const selectedLeads = useMemo(
    () => leads.filter((l) => selectedIds.includes(l.id)),
    [leads, selectedIds]
  );

  const previewText = useMemo(() => {
    const sample = selectedLeads[0] || eligibleLeads[0];
    const firstName = sample
      ? /^\d+$/.test(sample.name.replace(/\s+/g, ''))
        ? ''
        : sample.name.split(/\s+/)[0]
      : 'Maria';
    return firstName
      ? messageTemplate.replace(/\{nome\}/gi, firstName)
      : messageTemplate.replace(/,?\s*\{nome\}/gi, '');
  }, [messageTemplate, selectedLeads, eligibleLeads]);

  async function handleSuggestAI() {
    setSuggesting(true);
    try {
      const res = await api<{ suggestion: string }>('/api/remarketing/suggest', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMessageTemplate(res.suggestion);
      onNotify('Sugestão gerada pela IA!', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao gerar sugestão',
        'error'
      );
    } finally {
      setSuggesting(false);
    }
  }

  async function handleStart() {
    if (selectedIds.length === 0) {
      onNotify('Selecione pelo menos 1 lead na lista.', 'error');
      return;
    }
    setStarting(true);
    try {
      const res = await api<{
        campaign: RemarketingCampaign;
        skippedPurchased: number;
      }>('/api/remarketing/start', {
        method: 'POST',
        body: JSON.stringify({
          leadIds: selectedIds,
          messageTemplate,
          mediaId: selectedMediaId,
          minDelaySec,
          maxDelaySec,
          excludePurchased: true,
        }),
      });
      onNotify(
        `Remarketing iniciado para ${res.campaign.total_count} lead(s)!` +
          (res.skippedPurchased > 0
            ? ` (${res.skippedPurchased} comprador(es) protegido(s))`
            : ''),
        'success'
      );
      setSelectedIds([]);
      const detail = await api<{
        campaign: RemarketingCampaign;
        items: RemarketingItem[];
      }>(`/api/remarketing/campaigns/${res.campaign.id}`);
      setActiveDetails(detail);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao iniciar remarketing',
        'error'
      );
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    try {
      await api('/api/remarketing/cancel', { method: 'POST' });
      onNotify('Cancelamento solicitado.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao cancelar', 'error');
    }
  }

  const isRunning = activeDetails?.campaign.status === 'running';

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white flex items-center gap-2">
          <Megaphone className="w-6 h-6 text-amber-400" />
          Remarketing Manual Seguro
        </h2>
        <p className="text-sm text-slate-400">
          Selecione leads que pararam de responder e envie uma nova mensagem com intervalo seguro anti-bloqueio.
        </p>
      </div>

      {!whatsappConnected && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 text-xs text-amber-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
          Conecte seu WhatsApp em Configurações para poder disparar mensagens de remarketing.
        </div>
      )}

      {/* Active / Latest Campaign Live Tracker */}
      {activeDetails && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-white flex items-center gap-2">
                Campanha #{activeDetails.campaign.id}
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                    activeDetails.campaign.status === 'running'
                      ? 'bg-amber-500/20 text-amber-300'
                      : activeDetails.campaign.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {activeDetails.campaign.status === 'running'
                    ? 'Enviando...'
                    : activeDetails.campaign.status === 'completed'
                    ? 'Concluída'
                    : activeDetails.campaign.status === 'cancelled'
                    ? 'Cancelada'
                    : 'Falhou'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Enviados: {activeDetails.campaign.sent_count} /{' '}
                {activeDetails.campaign.total_count} • Falhas:{' '}
                {activeDetails.campaign.failed_count}
              </p>
            </div>

            {isRunning && (
              <button
                onClick={handleCancel}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" /> Parar Disparo
              </button>
            )}
          </div>

          <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{
                width: `${
                  activeDetails.campaign.total_count > 0
                    ? Math.round(
                        ((activeDetails.campaign.sent_count +
                          activeDetails.campaign.failed_count) /
                          activeDetails.campaign.total_count) *
                          100
                      )
                    : 0
                }%`,
              }}
            />
          </div>

          <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/70 text-xs">
            {activeDetails.items.map((item) => (
              <div
                key={item.id}
                className="py-2 flex items-center justify-between gap-2"
              >
                <div>
                  <span className="font-medium text-white">
                    {item.lead_name || `Lead #${item.lead_id}`}
                  </span>{' '}
                  <span className="text-slate-500">
                    {item.lead_phone ? formatPhone(item.lead_phone) : ''}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-medium ${
                    item.status === 'sent'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : item.status === 'failed'
                      ? 'bg-rose-500/15 text-rose-300'
                      : item.status === 'skipped'
                      ? 'bg-slate-700 text-slate-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {item.status === 'sent'
                    ? 'Enviado'
                    : item.status === 'failed'
                    ? `Erro: ${item.error || ''}`
                    : item.status === 'skipped'
                    ? `Pulado (${item.error || ''})`
                    : 'Na fila'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left: Lead selection */}
        <div className="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">
              1. Escolha os Leads ({selectedIds.length} selecionado(s))
            </h3>
            <span className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Compradores protegidos
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl bg-slate-950 border border-slate-800 text-white"
            >
              <option value="all">Todas as etapas</option>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              value={inactiveHours}
              onChange={(e) => setInactiveHours(Number(e.target.value))}
              className="px-3 py-2 text-xs rounded-xl bg-slate-950 border border-slate-800 text-white"
            >
              <option value={0}>Qualquer tempo sem resposta</option>
              <option value={2}>Sem resposta há +2 horas</option>
              <option value={12}>Sem resposta há +12 horas</option>
              <option value={24}>Sem resposta há +24 horas</option>
              <option value={48}>Sem resposta há +48 horas</option>
              <option value={168}>Sem resposta há +7 dias</option>
            </select>

            <label className="flex items-center gap-2 px-3 py-2 text-xs rounded-xl bg-slate-950 border border-slate-800 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={hidePurchased}
                onChange={(e) => setHidePurchased(e.target.checked)}
                className="accent-emerald-500"
              />
              Ocultar quem comprou
            </label>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{eligibleLeads.length} lead(s) neste filtro</span>
            <button
              onClick={toggleAllFiltered}
              className="text-emerald-400 hover:underline font-medium cursor-pointer"
            >
              Selecionar / Desmarcar todos filtrados
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/70 border border-slate-800 rounded-xl bg-slate-950/60">
            {eligibleLeads.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhum lead encontrado com esses filtros.
              </div>
            ) : (
              eligibleLeads.map((lead) => {
                const checked = selectedIds.includes(lead.id);
                const meta = getStageMeta(lead.stage);
                return (
                  <label
                    key={lead.id}
                    className={`flex items-center gap-3 p-3 cursor-pointer transition ${
                      checked ? 'bg-emerald-500/10' : 'hover:bg-slate-900/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={lead.purchased === 1}
                      onChange={() => toggleId(lead.id)}
                      className="accent-emerald-500 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white truncate">
                          {lead.name}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        {formatPhone(lead.phone)} • Última msg:{' '}
                        {formatRelativeTime(lead.last_lead_message_at || lead.created_at)}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Composer & Controls */}
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">2. Mensagem & Envio</h3>
            <button
              onClick={handleSuggestAI}
              disabled={suggesting}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {suggesting ? 'Gerando...' : 'Sugerir com IA'}
            </button>
          </div>

          <div>
            <textarea
              rows={5}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              placeholder="Escreva sua mensagem de remarketing..."
              className="w-full p-3 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500 resize-none"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Dica: use <code className="text-emerald-400">{'{nome}'}</code> para inserir o primeiro nome do lead automaticamente.
            </p>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Anexar imagem/vídeo de demonstração (opcional)
            </label>
            <select
              value={selectedMediaId ?? ''}
              onChange={(e) =>
                setSelectedMediaId(e.target.value ? Number(e.target.value) : null)
              }
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-950 border border-slate-800 text-white"
            >
              <option value="">Somente texto (sem mídia)</option>
              {mediaList.map((m) => (
                <option key={m.id} value={m.id}>
                  [{m.kind === 'video' ? 'Vídeo' : 'Imagem'}] {m.title}
                </option>
              ))}
            </select>
            {selectedMediaId && (() => {
              const m = mediaList.find((x) => x.id === selectedMediaId);
              if (!m) return null;
              return (
                <div className="mt-2 rounded-xl overflow-hidden border border-slate-800 bg-black">
                  {m.kind === 'video' ? (
                    <video
                      src={mediaSrc(m.url)}
                      controls
                      className="w-full max-h-36 object-contain"
                    />
                  ) : (
                    <img
                      src={mediaSrc(m.url)}
                      alt={m.title}
                      className="w-full max-h-36 object-contain"
                    />
                  )}
                </div>
              );
            })()}
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] font-semibold text-slate-400 mb-1">
              Prévia da mensagem:
            </div>
            <p className="text-xs text-slate-200 whitespace-pre-wrap">
              {previewText}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Intervalo mín. (seg)
              </label>
              <input
                type="number"
                min={3}
                max={120}
                value={minDelaySec}
                onChange={(e) => setMinDelaySec(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Intervalo máx. (seg)
              </label>
              <input
                type="number"
                min={5}
                max={180}
                value={maxDelaySec}
                onChange={(e) => setMaxDelaySec(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-400 flex items-start gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            Cada mensagem é enviada uma por vez com pausa aleatória entre {minDelaySec}s e {maxDelaySec}s para proteger seu WhatsApp.
          </p>

          <button
            onClick={handleStart}
            disabled={
              starting ||
              isRunning ||
              selectedIds.length === 0 ||
              !whatsappConnected
            }
            className="w-full py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {starting
              ? 'Iniciando...'
              : `Enviar para ${selectedIds.length} lead(s)`}
          </button>
        </div>
      </div>

      {/* Campaign history */}
      {campaigns.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-white mb-3">
            Histórico de Campanhas
          </h3>
          <div className="divide-y divide-slate-800 text-xs">
            {campaigns.map((c) => (
              <div
                key={c.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-slate-200 font-medium truncate">
                    #{c.id} — {c.message_template}
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    {new Date(c.created_at).toLocaleString('pt-BR')}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {c.sent_count}/{c.total_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    {c.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
