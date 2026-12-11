import { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  MessageSquare,
  Search,
  UserCheck,
} from 'lucide-react';
import { api, formatCurrency, formatPhone, formatRelativeTime } from '../lib/api';
import { STAGES, type Lead, type LeadStage } from '../types';

interface PipelinePageProps {
  leads: Lead[];
  onLeadUpdated: (lead: Lead) => void;
  onOpenChat: (leadId: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function PipelinePage({
  leads,
  onLeadUpdated,
  onOpenChat,
  onNotify,
}: PipelinePageProps) {
  const [search, setSearch] = useState('');

  const filtered = leads.filter((l) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      l.name.toLowerCase().includes(q) ||
      l.phone.includes(q) ||
      l.notes.toLowerCase().includes(q)
    );
  });

  async function updateStage(lead: Lead, stage: LeadStage) {
    try {
      const updated = await api<Lead>(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stage }),
      });
      onLeadUpdated(updated);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao mover lead', 'error');
    }
  }

  async function togglePurchased(lead: Lead) {
    try {
      const updated = await api<Lead>(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ purchased: lead.purchased === 0 }),
      });
      onLeadUpdated(updated);
      onNotify(
        updated.purchased ? 'Lead marcado como Comprou!' : 'Compra desmarcada.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar', 'error');
    }
  }

  return (
    <div className="p-6 h-[calc(100vh-3.5rem)] lg:h-screen flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 shrink-0">
        <div>
          <h2 className="text-2xl font-bold text-white">Funil de Vendas (CRM)</h2>
          <p className="text-sm text-slate-400">
            Organize seus leads por etapa, identifique quem esfriou e marque as vendas manualmente.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar leads..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-900 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-x-auto pb-2">
        <div className="flex gap-4 h-full min-w-max">
          {STAGES.map((stage) => {
            const items = filtered.filter((l) => l.stage === stage.id);
            return (
              <div
                key={stage.id}
                className="w-76 bg-slate-900/70 border border-slate-800 rounded-2xl flex flex-col max-h-full"
              >
                <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${stage.dotClass}`} />
                    <span className="text-sm font-semibold text-white">
                      {stage.label}
                    </span>
                  </div>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                    {items.length}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {items.length === 0 ? (
                    <div className="text-center text-xs text-slate-600 py-6">
                      Vazio
                    </div>
                  ) : (
                    items.map((lead) => (
                      <div
                        key={lead.id}
                        className="bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl p-3 space-y-2.5 transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-white truncate">
                              {lead.name}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {formatPhone(lead.phone)}
                            </div>
                          </div>
                          {lead.ai_paused === 1 ? (
                            <span
                              title="Atendimento Humano"
                              className="p-1 rounded-md bg-amber-500/15 text-amber-300"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span
                              title="IA Ativa"
                              className="p-1 rounded-md bg-emerald-500/15 text-emerald-300"
                            >
                              <Bot className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>

                        {lead.last_message_text && (
                          <p className="text-xs text-slate-400 line-clamp-2">
                            {lead.last_message_text}
                          </p>
                        )}

                        {lead.sale_value != null && lead.purchased === 1 && (
                          <div className="text-xs font-semibold text-emerald-400">
                            Venda: {formatCurrency(lead.sale_value)}
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatRelativeTime(lead.last_lead_message_at || lead.created_at)}
                          </span>
                          <select
                            value={lead.stage}
                            onChange={(e) =>
                              updateStage(lead, e.target.value as LeadStage)
                            }
                            className="bg-slate-900 border border-slate-800 rounded-md px-1.5 py-0.5 text-[11px] text-slate-300 focus:outline-none"
                          >
                            {STAGES.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
                          <button
                            onClick={() => onOpenChat(lead.id)}
                            className="flex-1 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs text-slate-200 font-medium flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                            Chat
                          </button>
                          <button
                            onClick={() => togglePurchased(lead)}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                              lead.purchased === 1
                                ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                                : 'bg-slate-900 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-300'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {lead.purchased === 1 ? 'Comprou' : 'Vendeu'}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
