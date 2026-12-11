import {
  Bot,
  CheckCircle2,
  Clock,
  DollarSign,
  Megaphone,
  MessageSquare,
  QrCode,
  TrendingUp,
  UserCheck,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrency } from '../lib/api';
import { STAGES, type DashboardData, type WhatsAppState } from '../types';

interface DashboardPageProps {
  data: DashboardData | null;
  whatsapp: WhatsAppState;
  onNavigate: (tab: string) => void;
  onToggleGlobalAI: () => void;
}

export function DashboardPage({
  data,
  whatsapp,
  onNavigate,
  onToggleGlobalAI,
}: DashboardPageProps) {
  const m = data?.metrics;
  const aiEnabled = data?.settings.ai_enabled ?? true;
  const hasKey = data?.settings.has_api_key ?? false;

  const stageCounts = new Map(
    (m?.byStage || []).map((s) => [s.stage, s.count])
  );

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Visão Geral</h2>
          <p className="text-sm text-slate-400">
            Acompanhe seu atendimento automático, vendas e remarketing em tempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onToggleGlobalAI}
            className={`px-4 py-2 rounded-xl text-sm font-medium border flex items-center gap-2 transition cursor-pointer ${
              aiEnabled
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Bot className="w-4 h-4" />
            IA Global: {aiEnabled ? 'Ligada' : 'Pausada'}
          </button>

          <button
            onClick={() => onNavigate('settings')}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 flex items-center gap-2 transition cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-emerald-400" />
            {whatsapp.status === 'connected' ? 'WhatsApp Conectado' : 'Conectar WhatsApp'}
          </button>
        </div>
      </div>

      {/* Checklist alerts when setup is incomplete */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {whatsapp.status !== 'connected' && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-amber-200">
                  WhatsApp ainda não conectado
                </p>
                <p className="text-xs text-amber-300/80 mt-0.5">
                  Escaneie o QR Code na aba Configurações para começar a atender leads automaticamente.
                </p>
              </div>
            </div>
            <button
              onClick={() => onNavigate('settings')}
              className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer"
            >
              Conectar
            </button>
          </div>
        )}

        {!hasKey && (
          <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Bot className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-sky-200">
                  Adicione sua chave gratuita de IA
                </p>
                <p className="text-xs text-sky-300/80 mt-0.5">
                  Configure sua chave gratuita do Google Gemini (ou Groq) para o chatbot responder sozinho.
                </p>
              </div>
            </div>
            <button
              onClick={() => onNavigate('settings')}
              className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg bg-sky-400 text-slate-950 hover:bg-sky-300 cursor-pointer"
            >
              Configurar
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium mb-2">
            <span>TOTAL DE LEADS</span>
            <Users className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-3xl font-bold text-white">{m?.totalLeads ?? 0}</div>
          <div className="text-xs text-slate-400 mt-1">
            {m?.unreadLeads ?? 0} conversa(s) não lida(s)
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium mb-2">
            <span>COMPRARAM (VENDAS)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-bold text-emerald-400">
            {m?.purchasedLeads ?? 0}
          </div>
          <div className="text-xs text-slate-400 mt-1 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            Conversão: {m?.conversionRate ?? 0}%
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium mb-2">
            <span>FATURAMENTO REGISTRADO</span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white">
            {formatCurrency(m?.totalRevenue)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Soma das vendas marcadas manualmente
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium mb-2">
            <span>ATENDIMENTO HUMANO</span>
            <UserCheck className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-3xl font-bold text-amber-300">
            {m?.humanModeLeads ?? 0}
          </div>
          <div className="text-xs text-slate-400 mt-1 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-orange-400" />
            {m?.inactiveNonBuyers ?? 0} sem resposta há +24h
          </div>
        </div>
      </div>

      {/* Funnel Summary & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white mb-4">
            Distribuição por Etapa do Funil
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {STAGES.map((stage) => (
              <div
                key={stage.id}
                onClick={() => onNavigate('pipeline')}
                className="bg-slate-950/70 hover:bg-slate-950 border border-slate-800 rounded-xl p-3.5 transition cursor-pointer"
              >
                <div className="flex items-center gap-2 text-xs text-slate-400 mb-1.5">
                  <span className={`w-2 h-2 rounded-full ${stage.dotClass}`} />
                  {stage.label}
                </div>
                <div className="text-2xl font-bold text-white">
                  {stageCounts.get(stage.id) || 0}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white mb-3">
              Ações Rápidas
            </h3>
            <div className="space-y-2.5">
              <button
                onClick={() => onNavigate('product')}
                className="w-full text-left px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 transition cursor-pointer"
              >
                <Bot className="w-4 h-4 text-emerald-400" />
                <div>
                  <div className="text-sm font-medium text-white">
                    Treinar Produto & Testar IA
                  </div>
                  <div className="text-xs text-slate-400">
                    Preço, entrega, dúvidas e simulador
                  </div>
                </div>
              </button>

              <button
                onClick={() => onNavigate('chat')}
                className="w-full text-left px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 transition cursor-pointer"
              >
                <MessageSquare className="w-4 h-4 text-sky-400" />
                <div>
                  <div className="text-sm font-medium text-white">
                    Abrir Chat ao Vivo
                  </div>
                  <div className="text-xs text-slate-400">
                    Assumir humano ou marcar vendas
                  </div>
                </div>
              </button>

              <button
                onClick={() => onNavigate('remarketing')}
                className="w-full text-left px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 transition cursor-pointer"
              >
                <Megaphone className="w-4 h-4 text-amber-400" />
                <div>
                  <div className="text-sm font-medium text-white">
                    Disparar Remarketing Manual
                  </div>
                  <div className="text-xs text-slate-400">
                    Recuperar leads que pararam de responder
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
