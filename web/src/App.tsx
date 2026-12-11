import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Bot,
  Kanban,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  Settings,
  X,
} from 'lucide-react';
import { api, clearToken, getToken } from './lib/api';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ChatPage } from './pages/ChatPage';
import { PipelinePage } from './pages/PipelinePage';
import { RemarketingPage } from './pages/RemarketingPage';
import { ProductPage } from './pages/ProductPage';
import { SettingsPage } from './pages/SettingsPage';
import type {
  AppSettings,
  ChatMessage,
  DashboardData,
  Lead,
  RemarketingCampaign,
  RemarketingItem,
  WhatsAppState,
} from './types';

type TabId =
  | 'dashboard'
  | 'chat'
  | 'pipeline'
  | 'remarketing'
  | 'product'
  | 'settings';

export function App() {
  const [authenticated, setAuthenticated] = useState<boolean>(Boolean(getToken()));
  const [tab, setTab] = useState<TabId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<number | null>(null);
  const [whatsapp, setWhatsapp] = useState<WhatsAppState>({
    status: 'disconnected',
    qrDataUrl: null,
    phoneNumber: null,
    pushName: null,
    lastError: null,
  });
  const [latestMsg, setLatestMsg] = useState<{
    message: ChatMessage;
    lead: Lead;
  } | null>(null);
  const [liveCampaignUpdate, setLiveCampaignUpdate] = useState<{
    campaign: RemarketingCampaign;
    items: RemarketingItem[];
  } | null>(null);

  const [toast, setToast] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);

  const notify = useCallback(
    (text: string, type: 'success' | 'error' = 'success') => {
      setToast({ text, type });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadInitialData = useCallback(async () => {
    try {
      const [dash, leadList] = await Promise.all([
        api<DashboardData>('/api/dashboard'),
        api<Lead[]>('/api/leads'),
      ]);
      setDashboard(dash);
      setWhatsapp(dash.whatsapp);
      setLeads(leadList);
    } catch {
      // handled by unauthorized listener if 401
    }
  }, []);

  const refreshDashboard = useCallback(async () => {
    try {
      const dash = await api<DashboardData>('/api/dashboard');
      setDashboard(dash);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setAuthenticated(false);
    window.addEventListener('zapcrm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('zapcrm:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    loadInitialData();

    const token = getToken();
    const socket: Socket = io({
      auth: { token },
    });

    socket.on('whatsapp:status', (state: WhatsAppState) => {
      setWhatsapp(state);
    });

    socket.on(
      'message:new',
      (payload: { message: ChatMessage; lead: Lead }) => {
        setLatestMsg(payload);
        setLeads((prev) => {
          const rest = prev.filter((l) => l.id !== payload.lead.id);
          return [payload.lead, ...rest];
        });
        refreshDashboard();
      }
    );

    socket.on('lead:update', (updated: Lead) => {
      setLeads((prev) => {
        const exists = prev.some((l) => l.id === updated.id);
        return exists
          ? prev.map((l) => (l.id === updated.id ? updated : l))
          : [updated, ...prev];
      });
      refreshDashboard();
    });

    socket.on('lead:delete', ({ id }: { id: number }) => {
      setLeads((prev) => prev.filter((l) => l.id !== id));
      refreshDashboard();
    });

    socket.on(
      'remarketing:update',
      (payload: { campaign: RemarketingCampaign; items: RemarketingItem[] }) => {
        setLiveCampaignUpdate(payload);
      }
    );

    socket.on('ai:error', (payload: { error: string }) => {
      notify(`Erro na IA: ${payload.error}`, 'error');
    });

    return () => {
      socket.disconnect();
    };
  }, [authenticated, loadInitialData, refreshDashboard, notify]);

  if (!authenticated) {
    return <LoginPage onSuccess={() => setAuthenticated(true)} />;
  }

  const totalUnread = leads.reduce((sum, l) => sum + (l.unread_count || 0), 0);

  async function handleToggleGlobalAI() {
    const current = dashboard?.settings.ai_enabled ?? true;
    try {
      await api<AppSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ ai_enabled: !current }),
      });
      await refreshDashboard();
      notify(
        !current ? 'IA global ativada!' : 'IA global pausada para todos os chats.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao alternar IA', 'error');
    }
  }

  function handleLeadUpdated(updated: Lead) {
    setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    refreshDashboard();
  }

  function handleLeadCreated(created: Lead) {
    setLeads((prev) => {
      const rest = prev.filter((l) => l.id !== created.id);
      return [created, ...rest];
    });
    refreshDashboard();
  }

  function handleLeadDeleted(id: number) {
    setLeads((prev) => prev.filter((l) => l.id !== id));
    refreshDashboard();
  }

  function handleLogout() {
    clearToken();
    setAuthenticated(false);
  }

  const navItems: Array<{
    id: TabId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Visão Geral', icon: LayoutDashboard },
    {
      id: 'chat',
      label: 'Chat ao Vivo',
      icon: MessageSquare,
      badge: totalUnread > 0 ? totalUnread : undefined,
    },
    { id: 'pipeline', label: 'Funil CRM', icon: Kanban },
    { id: 'remarketing', label: 'Remarketing', icon: Megaphone },
    { id: 'product', label: 'Produto & IA', icon: Package },
    { id: 'settings', label: 'WhatsApp & Config', icon: Settings },
  ];

  const statusColor =
    whatsapp.status === 'connected'
      ? 'bg-emerald-400'
      : whatsapp.status === 'qr' || whatsapp.status === 'connecting'
      ? 'bg-amber-400 animate-pulse'
      : 'bg-rose-400';

  const statusText =
    whatsapp.status === 'connected'
      ? 'WhatsApp Online'
      : whatsapp.status === 'qr'
      ? 'Ler QR Code'
      : whatsapp.status === 'connecting'
      ? 'Conectando...'
      : 'WhatsApp Offline';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <div className="lg:hidden h-14 px-4 border-b border-slate-800 bg-slate-900 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2 font-bold text-white">
          <Bot className="w-5 h-5 text-emerald-400" />
          ZapCRM IA
        </div>
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 text-slate-300 hover:text-white"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-64 shrink-0 border-r border-slate-800 bg-slate-900/90 flex-col lg:h-screen lg:sticky lg:top-0 z-20`}
      >
        <div className="hidden lg:flex items-center gap-2.5 px-5 py-5 border-b border-slate-800">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-white leading-tight">ZapCRM IA</div>
            <div className="text-[11px] text-slate-400">Chatbot + CRM Pessoal</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-300 hover:bg-slate-800/80 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="min-w-5 h-5 px-1.5 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <button
            onClick={() => {
              setTab('settings');
              setMobileMenuOpen(false);
            }}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2.5 text-xs text-slate-200 hover:border-slate-700 cursor-pointer"
          >
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusColor}`} />
            <span className="truncate font-medium">{statusText}</span>
          </button>

          <button
            onClick={handleLogout}
            className="w-full px-3 py-2 rounded-xl text-xs text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center gap-2 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair do Painel
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {tab === 'dashboard' && (
          <DashboardPage
            data={dashboard}
            whatsapp={whatsapp}
            onNavigate={(next) => setTab(next as TabId)}
            onToggleGlobalAI={handleToggleGlobalAI}
          />
        )}

        {tab === 'chat' && (
          <ChatPage
            leads={leads}
            selectedLeadId={selectedLeadId}
            onSelectLead={setSelectedLeadId}
            onLeadUpdated={handleLeadUpdated}
            onLeadDeleted={handleLeadDeleted}
            onLeadCreated={handleLeadCreated}
            latestIncomingMessage={latestMsg}
            whatsappConnected={whatsapp.status === 'connected'}
            onNotify={notify}
          />
        )}

        {tab === 'pipeline' && (
          <PipelinePage
            leads={leads}
            onLeadUpdated={handleLeadUpdated}
            onOpenChat={(id) => {
              setSelectedLeadId(id);
              setTab('chat');
            }}
            onNotify={notify}
          />
        )}

        {tab === 'remarketing' && (
          <RemarketingPage
            leads={leads}
            whatsappConnected={whatsapp.status === 'connected'}
            liveCampaignUpdate={liveCampaignUpdate}
            onNotify={notify}
          />
        )}

        {tab === 'product' && <ProductPage onNotify={notify} />}

        {tab === 'settings' && (
          <SettingsPage
            whatsapp={whatsapp}
            onNotify={notify}
            onSettingsChanged={() => refreshDashboard()}
          />
        )}
      </main>

      {/* Toast notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl text-sm font-medium shadow-2xl border max-w-md ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-700 text-rose-100'
              : 'bg-emerald-950/95 border-emerald-700 text-emerald-100'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default App;
