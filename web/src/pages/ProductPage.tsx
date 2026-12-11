import { useEffect, useState, type FormEvent } from 'react';
import {
  Bot,
  Package,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ProductConfig } from '../types';

interface ProductPageProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface SimTurn {
  role: 'user' | 'assistant';
  content: string;
}

export function ProductPage({ onNotify }: ProductPageProps) {
  const [form, setForm] = useState<ProductConfig | null>(null);
  const [saving, setSaving] = useState(false);

  // Simulator state
  const [simHistory, setSimHistory] = useState<SimTurn[]>([]);
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);

  useEffect(() => {
    api<ProductConfig>('/api/product')
      .then(setForm)
      .catch((err) => onNotify(err.message, 'error'));
  }, []);

  function updateField<K extends keyof ProductConfig>(
    key: K,
    value: ProductConfig[K]
  ) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const updated = await api<ProductConfig>('/api/product', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm(updated);
      onNotify('Informações do produto salvas! A IA já está atualizada.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSimulate(e: FormEvent) {
    e.preventDefault();
    if (!simInput.trim() || simLoading) return;
    const nextHistory: SimTurn[] = [
      ...simHistory,
      { role: 'user', content: simInput.trim() },
    ];
    setSimHistory(nextHistory);
    setSimInput('');
    setSimLoading(true);
    try {
      // Save latest product edits first if any, or simulate with saved config
      if (form) {
        await api('/api/product', {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      }
      const res = await api<{ reply: string; requestHuman: boolean }>(
        '/api/product/simulate',
        {
          method: 'POST',
          body: JSON.stringify({
            history: nextHistory,
            leadName: 'João (Teste)',
          }),
        }
      );
      setSimHistory([
        ...nextHistory,
        {
          role: 'assistant',
          content:
            res.reply +
            (res.requestHuman
              ? '\n\n[Sistema: IA sinalizou transbordo para atendimento humano]'
              : ''),
        },
      ]);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao simular IA',
        'error'
      );
    } finally {
      setSimLoading(false);
    }
  }

  if (!form) {
    return (
      <div className="p-6 text-sm text-slate-400">
        Carregando informações do produto...
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white flex items-center gap-2">
          <Package className="w-6 h-6 text-emerald-400" />
          Produto & Cérebro da IA
        </h2>
        <p className="text-sm text-slate-400">
          Explique aqui tudo sobre seu produto (valor, como recebe, benefícios e dúvidas). A IA usa isso para atender quem chega dos anúncios.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Nome do Produto / Oferta
              </label>
              <input
                type="text"
                value={form.product_name}
                onChange={(e) => updateField('product_name', e.target.value)}
                placeholder="Ex.: Método Vendas Rápidas / Kit Skincare"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Valor / Preço
              </label>
              <input
                type="text"
                value={form.price}
                onChange={(e) => updateField('price', e.target.value)}
                placeholder="Ex.: R$ 97 à vista ou 12x de R$ 9,74"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Formas de Pagamento
              </label>
              <input
                type="text"
                value={form.payment_methods}
                onChange={(e) => updateField('payment_methods', e.target.value)}
                placeholder="Ex.: Pix com aprovação imediata ou Cartão em até 12x"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Link de Compra / Chave Pix
              </label>
              <input
                type="text"
                value={form.payment_link}
                onChange={(e) => updateField('payment_link', e.target.value)}
                placeholder="Ex.: https://seucheckout.com/oferta"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              O que é o produto (Explicação completa)
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => updateField('description', e.target.value)}
              placeholder="Explique com suas palavras o que o produto faz, para quem é e o que vem incluso..."
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Como o cliente recebe (Entrega / Acesso)
            </label>
            <textarea
              rows={2}
              value={form.delivery_info}
              onChange={(e) => updateField('delivery_info', e.target.value)}
              placeholder="Ex.: Assim que o pagamento é confirmado, o acesso chega na hora no e-mail e no WhatsApp (ou envio pelos Correios em 3-7 dias com código de rastreio)..."
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Principais Benefícios e Garantia
            </label>
            <textarea
              rows={2}
              value={form.benefits}
              onChange={(e) => updateField('benefits', e.target.value)}
              placeholder="Ex.: Garantia de 7 dias, suporte incluso, entrega rápida, bônus exclusivo..."
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Dúvidas Frequentes e Objeções (FAQ)
            </label>
            <textarea
              rows={3}
              value={form.faq}
              onChange={(e) => updateField('faq', e.target.value)}
              placeholder="Ex.: Funciona para iniciantes? Sim! Tem mensalidade? Não, pagamento único..."
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Tom de Voz
              </label>
              <input
                type="text"
                value={form.tone_of_voice}
                onChange={(e) => updateField('tone_of_voice', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Como abordar leads vindos de anúncio
              </label>
              <input
                type="text"
                value={form.welcome_hint}
                onChange={(e) => updateField('welcome_hint', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Regras Extras da IA
            </label>
            <textarea
              rows={2}
              value={form.extra_rules}
              onChange={(e) => updateField('extra_rules', e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Salvar Treinamento da IA'}
          </button>
        </form>

        {/* Live AI Simulator */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col h-[640px] lg:sticky lg:top-6">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                Simulador de Atendimento
              </h3>
              <p className="text-[11px] text-slate-400">
                Teste como a IA responde seus clientes antes de ligar no WhatsApp.
              </p>
            </div>
            <button
              onClick={() => setSimHistory([])}
              title="Reiniciar teste"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {simHistory.length === 0 ? (
              <div className="text-center py-10 space-y-3">
                <Bot className="w-10 h-10 text-emerald-400/40 mx-auto" />
                <p className="text-xs text-slate-400">
                  Mande uma mensagem como se fosse um cliente chegando do seu anúncio:
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {[
                    'Oi, vi o anúncio! Quanto custa?',
                    'Como eu recebo depois de pagar?',
                    'Quero falar com um atendente humano',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setSimInput(prompt)}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    >
                      "{prompt}"
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              simHistory.map((turn, idx) => (
                <div
                  key={idx}
                  className={`flex ${
                    turn.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                      turn.role === 'user'
                        ? 'bg-sky-900/60 border border-sky-700/50 text-sky-50'
                        : 'bg-emerald-900/50 border border-emerald-700/40 text-emerald-50'
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase opacity-75 mb-1 flex items-center gap-1">
                      {turn.role === 'user' ? (
                        <>
                          <User className="w-3 h-3" /> Cliente (Você testando)
                        </>
                      ) : (
                        <>
                          <Bot className="w-3 h-3" /> Resposta da IA
                        </>
                      )}
                    </div>
                    {turn.content}
                  </div>
                </div>
              ))
            )}
            {simLoading && (
              <div className="text-xs text-emerald-400 animate-pulse">
                IA digitando resposta...
              </div>
            )}
          </div>

          <form
            onSubmit={handleSimulate}
            className="p-3 border-t border-slate-800 flex items-center gap-2"
          >
            <input
              type="text"
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder="Simule a pergunta de um lead..."
              disabled={simLoading}
              className="flex-1 px-3.5 py-2 text-sm rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={!simInput.trim() || simLoading}
              className="p-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
