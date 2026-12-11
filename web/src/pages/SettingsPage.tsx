import { useEffect, useState, type FormEvent } from 'react';
import {
  Bot,
  CheckCircle2,
  KeyRound,
  Loader2,
  Power,
  QrCode,
  RefreshCw,
  Save,
  Shield,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { api, formatPhone } from '../lib/api';
import type { AIProvider, AppSettings, WhatsAppState } from '../types';

interface SettingsPageProps {
  whatsapp: WhatsAppState;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onSettingsChanged: (settings: AppSettings) => void;
}

export function SettingsPage({
  whatsapp,
  onNotify,
  onSettingsChanged,
}: SettingsPageProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [connectingWA, setConnectingWA] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  useEffect(() => {
    api<AppSettings>('/api/settings')
      .then(setSettings)
      .catch((err) => onNotify(err.message, 'error'));
  }, []);

  async function handleConnectWA() {
    setConnectingWA(true);
    try {
      await api('/api/whatsapp/connect', { method: 'POST' });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao conectar', 'error');
    } finally {
      setConnectingWA(false);
    }
  }

  async function handleDisconnectWA(clearSession: boolean) {
    try {
      await api('/api/whatsapp/disconnect', {
        method: 'POST',
        body: JSON.stringify({ clearSession }),
      });
      onNotify(
        clearSession
          ? 'Sessão removida. Você pode escanear um novo QR Code.'
          : 'WhatsApp desconectado.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao desconectar', 'error');
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await api<AppSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      onSettingsChanged(updated);
      onNotify('Configurações salvas!', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setSavingPass(true);
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Senha alterada com sucesso!', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao alterar senha',
        'error'
      );
    } finally {
      setSavingPass(false);
    }
  }

  function handleProviderChange(provider: AIProvider) {
    setSettings((prev) =>
      prev
        ? {
            ...prev,
            ai_provider: provider,
            ai_model:
              provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gemini-3.5-flash-lite',
          }
        : prev
    );
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white">
          Conexão WhatsApp & Configurações
        </h2>
        <p className="text-sm text-slate-400">
          Conecte seu número via QR Code, configure sua chave gratuita de IA e ajuste o comportamento do bot.
        </p>
      </div>

      {/* WhatsApp QR Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <div className="flex flex-col md:flex-row gap-6 items-start md:items-center justify-between">
          <div className="space-y-2 max-w-lg">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-bold text-white">
                Conexão WhatsApp (QR Code)
              </h3>
            </div>

            {whatsapp.status === 'connected' && (
              <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Conectado
                {whatsapp.phoneNumber
                  ? ` • ${formatPhone(whatsapp.phoneNumber)}`
                  : ''}
                {whatsapp.pushName ? ` (${whatsapp.pushName})` : ''}
              </div>
            )}

            {whatsapp.status === 'connecting' && (
              <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Conectando ao WhatsApp...
              </div>
            )}

            {whatsapp.status === 'qr' && (
              <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                <QrCode className="w-3.5 h-3.5" />
                Aguardando leitura do QR Code no seu celular
              </div>
            )}

            {whatsapp.status === 'disconnected' && (
              <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                <WifiOff className="w-3.5 h-3.5" />
                Desconectado
              </div>
            )}

            <p className="text-xs text-slate-400 leading-relaxed">
              No seu celular, abra o WhatsApp → <strong>Dispositivos conectados</strong> →{' '}
              <strong>Conectar um dispositivo</strong> e aponte a câmera para o QR Code. Quando o servidor estiver na nuvem, a conexão continua 24/7 mesmo com o seu PC desligado.
            </p>

            {whatsapp.lastError && (
              <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                {whatsapp.lastError}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              {whatsapp.status === 'disconnected' && (
                <button
                  onClick={handleConnectWA}
                  disabled={connectingWA}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  {connectingWA ? 'Gerando QR...' : 'Gerar QR Code / Conectar'}
                </button>
              )}

              {(whatsapp.status === 'connected' ||
                whatsapp.status === 'connecting' ||
                whatsapp.status === 'qr') && (
                <>
                  <button
                    onClick={() => handleDisconnectWA(false)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5" /> Pausar Conexão
                  </button>
                  <button
                    onClick={() => handleDisconnectWA(true)}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Deslogar / Trocar Número
                  </button>
                </>
              )}
            </div>
          </div>

          {whatsapp.qrDataUrl && (
            <div className="bg-white p-3 rounded-2xl shadow-xl shrink-0">
              <img
                src={whatsapp.qrDataUrl}
                alt="QR Code WhatsApp"
                className="w-52 h-52 object-contain"
              />
            </div>
          )}
        </div>
      </div>

      {/* AI & Bot Behavior Settings */}
      {settings && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-bold text-white">
                Inteligência Artificial & Comportamento
              </h3>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.ai_enabled}
                onChange={(e) =>
                  setSettings({ ...settings, ai_enabled: e.target.checked })
                }
                className="accent-emerald-500 w-4 h-4"
              />
              Bot IA Ligado Globalmente
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Provedor de IA (Gratuito)
              </label>
              <select
                value={settings.ai_provider}
                onChange={(e) =>
                  handleProviderChange(e.target.value as AIProvider)
                }
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
              >
                <option value="gemini">Google Gemini (Free Tier — Recomendado)</option>
                <option value="groq">Groq / Llama 3.3 (Free Tier)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Modelo
              </label>
              <input
                type="text"
                value={settings.ai_model}
                onChange={(e) =>
                  setSettings({ ...settings, ai_model: e.target.value })
                }
                placeholder={
                  settings.ai_provider === 'groq'
                    ? 'llama-3.3-70b-versatile'
                    : 'gemini-3.5-flash-lite'
                }
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
            </div>
          </div>

          {settings.ai_provider === 'gemini' ? (
            <div>
              <label className="block text-xs text-slate-300 mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                Chave API Google Gemini
              </label>
              <input
                type="password"
                value={settings.gemini_api_key}
                onChange={(e) =>
                  setSettings({ ...settings, gemini_api_key: e.target.value })
                }
                placeholder="Cole sua chave AIza..."
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Crie sua chave gratuita em{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:underline"
                >
                  aistudio.google.com/apikey
                </a>
                .
              </p>
            </div>
          ) : (
            <div>
              <label className="block text-xs text-slate-300 mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                Chave API Groq
              </label>
              <input
                type="password"
                value={settings.groq_api_key}
                onChange={(e) =>
                  setSettings({ ...settings, groq_api_key: e.target.value })
                }
                placeholder="Cole sua chave gsk_..."
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Crie sua chave gratuita em{' '}
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  console.groq.com/keys
                </a>
                .
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Agrupar mensagens picadas (segundos de espera)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={settings.debounce_seconds}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    debounce_seconds: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Se o cliente mandar várias mensagens seguidas, a IA espera esse tempo e responde tudo de uma vez.
              </p>
            </div>

            <div className="flex items-start pt-5">
              <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.auto_pause_on_human_reply}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      auto_pause_on_human_reply: e.target.checked,
                    })
                  }
                  className="accent-emerald-500 w-4 h-4 mt-0.5"
                />
                <span>
                  <strong className="text-white">
                    Pausar IA automaticamente ao responder manualmente
                  </strong>
                  <br />
                  <span className="text-slate-400">
                    Quando você responder pelo painel ou direto pelo celular, a IA pausa naquele chat para não atropelar seu atendimento.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </form>
      )}

      {/* Admin password */}
      <form
        onSubmit={handleChangePassword}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-sky-400" />
          <h3 className="text-base font-bold text-white">
            Segurança do Painel (Senha de Acesso)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Senha Atual
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Nova Senha
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={4}
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={savingPass || !currentPassword || !newPassword}
          className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          {savingPass ? 'Alterando...' : 'Atualizar Senha'}
        </button>
      </form>
    </div>
  );
}
