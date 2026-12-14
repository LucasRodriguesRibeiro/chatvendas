import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bot,
  Film,
  Image as ImageIcon,
  Package,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { api, apiUpload, formatFileSize, mediaSrc } from '../lib/api';
import type { ProductConfig, ProductMedia } from '../types';

interface ProductPageProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface SimTurn {
  role: 'user' | 'assistant';
  content: string;
  media?: ProductMedia[];
}

export function ProductPage({ onNotify }: ProductPageProps) {
  const [form, setForm] = useState<ProductConfig | null>(null);
  const [saving, setSaving] = useState(false);

  // Media library state
  const [mediaList, setMediaList] = useState<ProductMedia[]>([]);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaCaption, setMediaCaption] = useState('');
  const [mediaTrigger, setMediaTrigger] = useState(
    'Quando o cliente perguntar como funciona por dentro ou pedir para ver o produto'
  );
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Simulator state
  const [simHistory, setSimHistory] = useState<SimTurn[]>([]);
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);

  useEffect(() => {
    api<ProductConfig>('/api/product')
      .then(setForm)
      .catch((err) => onNotify(err.message, 'error'));
    api<ProductMedia[]>('/api/media')
      .then(setMediaList)
      .catch(() => {});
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

  async function handleUploadMedia(e: FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      onNotify('Escolha uma imagem ou vídeo primeiro.', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('title', mediaTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, ''));
      fd.append('caption', mediaCaption.trim());
      fd.append('trigger_hint', mediaTrigger.trim());
      const created = await apiUpload<ProductMedia>('/api/media', fd);
      setMediaList((prev) => [created, ...prev]);
      setUploadFile(null);
      setMediaTitle('');
      setMediaCaption('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      onNotify(
        `${created.kind === 'video' ? 'Vídeo' : 'Imagem'} "${created.title}" adicionado! A IA já sabe quando enviar.`,
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao enviar mídia',
        'error'
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteMedia(item: ProductMedia) {
    if (!window.confirm(`Remover "${item.title}" da biblioteca?`)) return;
    try {
      await api(`/api/media/${item.id}`, { method: 'DELETE' });
      setMediaList((prev) => prev.filter((m) => m.id !== item.id));
      onNotify('Mídia removida.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao remover', 'error');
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
      if (form) {
        await api('/api/product', {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      }
      const res = await api<{
        reply: string;
        requestHuman: boolean;
        mediaToSend?: ProductMedia[];
      }>('/api/product/simulate', {
        method: 'POST',
        body: JSON.stringify({
          history: nextHistory.map((t) => ({
            role: t.role,
            content:
              t.content +
              (t.media && t.media.length > 0
                ? ` [Mídia enviada anteriormente: ${t.media
                    .map((m) => `"${m.title}" (ID ${m.id})`)
                    .join(', ')}]`
                : ''),
          })),
          leadName: 'João (Teste)',
        }),
      });
      setSimHistory([
        ...nextHistory,
        {
          role: 'assistant',
          content:
            res.reply +
            (res.requestHuman
              ? '\n\n[Sistema: IA sinalizou transbordo para atendimento humano]'
              : ''),
          media: res.mediaToSend || [],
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
          Produto, Mídias & Cérebro da IA
        </h2>
        <p className="text-sm text-slate-400">
          Explique tudo sobre seu produto e suba imagens/vídeos de demonstração. A IA usa isso e envia as mídias automaticamente no momento certo da conversa.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Product Form + Media Library */}
        <div className="lg:col-span-7 space-y-6">
          {/* Product Details Form */}
          <form
            onSubmit={handleSave}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-white">
              Informações do Produto
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nome do Produto / Oferta
                </label>
                <input
                  type="text"
                  value={form.product_name}
                  onChange={(e) => updateField('product_name', e.target.value)}
                  placeholder="Ex.: Simulados CNH / Curso / Produto Físico"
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
                  placeholder="Ex.: R$ 19,90 à vista no Pix"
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
                  placeholder="Ex.: Pix com liberação imediata ou Cartão"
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
                placeholder="Ex.: Assim que o pagamento é confirmado, o acesso chega na hora no e-mail e no WhatsApp..."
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
                placeholder="Ex.: Garantia de 7 dias, suporte incluso, acesso vitalício..."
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
                placeholder="Ex.: Funciona no celular? Sim! Tem mensalidade? Não, pagamento único..."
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

          {/* Product Demonstration Media Library */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-emerald-400" />
                Imagens & Vídeos de Demonstração ({mediaList.length})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Suba prints, fotos ou vídeos curtos (.mp4 até 30 MB). A IA envia automaticamente na hora certa, e você também pode enviar com 1 clique no Chat ou Remarketing.
              </p>
            </div>

            <form
              onSubmit={handleUploadMedia}
              className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Arquivo (Imagem ou Vídeo)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/webm,video/quicktime"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setUploadFile(f);
                      if (f && !mediaTitle) {
                        setMediaTitle(f.name.replace(/\.[^.]+$/, ''));
                      }
                    }}
                    className="w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-500/20 file:text-emerald-300 hover:file:bg-emerald-500/30 file:cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Título da Mídia
                  </label>
                  <input
                    type="text"
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    placeholder="Ex.: Vídeo demonstração por dentro"
                    className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-900 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Legenda enviada no WhatsApp (opcional)
                </label>
                <input
                  type="text"
                  value={mediaCaption}
                  onChange={(e) => setMediaCaption(e.target.value)}
                  placeholder="Ex.: Olha só como o sistema funciona na prática!"
                  className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-900 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Quando a IA deve enviar automaticamente?
                </label>
                <input
                  type="text"
                  value={mediaTrigger}
                  onChange={(e) => setMediaTrigger(e.target.value)}
                  placeholder="Ex.: Quando o cliente pedir para ver por dentro ou perguntar como funciona"
                  className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-900 border border-slate-800 text-white focus:outline-none focus:border-emerald-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    'Logo na primeira apresentação do produto',
                    'Quando o cliente perguntar como funciona por dentro ou pedir vídeo/print',
                    'Quando o cliente pedir prova social ou depoimentos',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMediaTrigger(preset)}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={uploading || !uploadFile}
                className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Enviando...' : 'Adicionar Imagem / Vídeo'}
              </button>
            </form>

            {mediaList.length === 0 ? (
              <div className="text-center text-xs text-slate-500 py-4">
                Nenhuma imagem ou vídeo cadastrado ainda.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {mediaList.map((item) => (
                  <div
                    key={item.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="h-36 bg-black flex items-center justify-center relative">
                      {item.kind === 'video' ? (
                        <video
                          src={mediaSrc(item.url)}
                          controls
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <img
                          src={mediaSrc(item.url)}
                          alt={item.title}
                          className="w-full h-full object-contain"
                        />
                      )}
                      <span className="absolute top-2 left-2 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-slate-950/85 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                        {item.kind === 'video' ? (
                          <>
                            <Film className="w-3 h-3" /> Vídeo
                          </>
                        ) : (
                          <>
                            <ImageIcon className="w-3 h-3" /> Imagem
                          </>
                        )}
                      </span>
                    </div>
                    <div className="p-3 space-y-1.5 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold text-white truncate">
                            {item.title}
                          </div>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            {formatFileSize(item.size_bytes)}
                          </span>
                        </div>
                        {item.caption && (
                          <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">
                            Legenda: {item.caption}
                          </p>
                        )}
                        {item.trigger_hint && (
                          <p className="text-[11px] text-emerald-400/90 mt-1 line-clamp-2">
                            IA envia: {item.trigger_hint}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMedia(item)}
                        className="mt-2 w-full py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Remover
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right column: Live AI Simulator */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col h-[660px] lg:sticky lg:top-6">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                Simulador de Atendimento
              </h3>
              <p className="text-[11px] text-slate-400">
                Teste o texto e o envio automático das suas imagens/vídeos de demonstração.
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
                    'Tem algum vídeo ou print mostrando como é por dentro?',
                    'Como eu recebo depois de pagar?',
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
                  className={`flex flex-col gap-2 ${
                    turn.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  {turn.content && (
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
                  )}

                  {turn.media &&
                    turn.media.map((m) => (
                      <div
                        key={m.id}
                        className="max-w-[85%] rounded-2xl overflow-hidden bg-emerald-950/70 border border-emerald-700/40"
                      >
                        <div className="px-3 py-1.5 text-[10px] font-semibold uppercase text-emerald-300 flex items-center gap-1">
                          {m.kind === 'video' ? (
                            <Film className="w-3 h-3" />
                          ) : (
                            <ImageIcon className="w-3 h-3" />
                          )}
                          IA enviaria esta mídia: {m.title}
                        </div>
                        {m.kind === 'video' ? (
                          <video
                            src={mediaSrc(m.url)}
                            controls
                            className="w-full max-h-56 bg-black"
                          />
                        ) : (
                          <img
                            src={mediaSrc(m.url)}
                            alt={m.title}
                            className="w-full max-h-56 object-contain bg-black"
                          />
                        )}
                        {m.caption && (
                          <div className="px-3 py-2 text-xs text-emerald-50">
                            {m.caption}
                          </div>
                        )}
                      </div>
                    ))}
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
