# ZapCRM IA — Chatbot WhatsApp com IA + CRM de Vendas

Sistema pessoal, leve e gratuito para atender leads de anúncios automaticamente no WhatsApp, gerenciar seu funil de vendas, marcar compradores manualmente, assumir atendimento humanizado e disparar remarketing manual seguro.

## Funcionalidades
- **Conexão WhatsApp via QR Code** (`@whiskeysockets/baileys`) sem custo por mensagem.
- **Cérebro do Produto + Simulador de IA:** cadastre preço, entrega, benefícios e dúvidas frequentes e teste as respostas no simulador integrado.
- **IA Gratuita:** compatível com **Google Gemini (Free Tier)** e **Groq (Free Tier)**.
- **Atendimento Humanizado (Transbordo):** pause a IA em qualquer conversa com 1 clique (ou pausa automática quando você responde manualmente pelo painel ou celular).
- **CRM & Funil de Vendas:** organização por etapa, anotações manuais e botão rápido **Marcar como Comprou**.
- **Remarketing Manual Seguro:** selecione leads que pararam de responder (compradores ficam protegidos automaticamente), personalize com `{nome}` ou sugestão da IA, e envie em fila com intervalo aleatório anti-bloqueio.

## Rodando localmente no seu PC

```bash
# 1. Instalar dependências
npm run install:all

# 2. Compilar frontend e backend
npm run build

# 3. Iniciar o sistema
npm start
```

Acesse: **http://localhost:3001** (senha inicial padrão: `admin123`, definida em `.env`).

Para desenvolvimento com hot-reload:
- Terminal 1: `npm run dev:server`
- Terminal 2: `npm run dev:web` (acesso em http://localhost:5173)

## Rodando 24/7 com o PC desligado (Gratuito)
Veja o passo a passo completo em [DEPLOY_GRATUITO.md](./DEPLOY_GRATUITO.md).
