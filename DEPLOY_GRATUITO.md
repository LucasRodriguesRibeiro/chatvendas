# Como Rodar o ZapCRM IA 24/7 de Graça (com o PC desligado)

Como o bot se conecta ao WhatsApp via **QR Code (Baileys)**, ele precisa ficar rodando em um servidor que **nunca hiberna**. A melhor opção gratuita e definitiva é a **Oracle Cloud Always Free** (máquina virtual Linux gratuita para sempre).

---

## Passo 1 — Criar a Máquina Virtual Gratuita (Oracle Cloud)

1. Crie uma conta gratuita em https://www.oracle.com/cloud/free/
   *(Exige cartão de crédito apenas para verificação anti-fraude — no plano Always Free nada é cobrado.)*
2. No painel da Oracle Cloud, vá em **Compute → Instances → Create Instance**.
3. Em **Image and shape**, escolha:
   - **Image:** Ubuntu 24.04 (ou 22.04)
   - **Shape:** `VM.Standard.A1.Flex` (Ampere ARM — Always Free, pode colocar 1 ou 2 OCPUs e 6 GB de RAM) **ou** `VM.Standard.E2.1.Micro` (Always Free).
4. Em **Add SSH keys**, clique em **Save private key** (guarde esse arquivo `.key` no seu PC).
5. Clique em **Create**.

---

## Passo 2 — Liberar a Porta 3001 no Firewall da Oracle

1. Na página da instância criada, clique na **Subnet** (em *Primary VNIC*).
2. Clique na **Default Security List**.
3. Clique em **Add Ingress Rules** e preencha:
   - **Source CIDR:** `0.0.0.0/0`
   - **IP Protocol:** `TCP`
   - **Destination Port Range:** `3001` *(ou `80,443` se quiser usar domínio com HTTPS depois)*
4. Salve.

---

## Passo 3 — Instalar Docker na VM e Subir o Sistema

Conecte na sua VM pelo terminal (PowerShell no Windows):

```powershell
ssh -i caminho\para\sua-chave.key ubuntu@IP_PUBLICO_DA_VM
```

Dentro da VM Ubuntu, execute:

```bash
# 1. Instalar Docker e Docker Compose
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker

# 2. Liberar porta no firewall interno do Ubuntu (se estiver ativo)
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3001 -j ACCEPT
sudo netfilter-persistent save 2>/dev/null || true

# 3. Baixar o projeto do seu GitHub
git clone https://github.com/LucasRodriguesRibeiro/chatvendas.git
cd chatvendas

# 4. Configurar sua senha forte
cp .env.example .env
nano .env
# -> Troque ADMIN_PASSWORD e JWT_SECRET por valores fortes!

# 5. Subir o sistema 24/7 em segundo plano
docker compose up -d --build
```

Pronto! Agora acesse pelo navegador do PC ou celular:

```text
http://IP_PUBLICO_DA_VM:3001
```

---

## Passo 4 — Conectar WhatsApp e IA (Gratuito)

1. Faça login com a senha que você definiu no `.env`.
2. Vá em **WhatsApp & Config**:
   - Cole sua chave gratuita do **Google Gemini** (gerada em https://aistudio.google.com/apikey) ou **Groq** (https://console.groq.com/keys).
   - Clique em **Gerar QR Code / Conectar** e escaneie com o WhatsApp do seu celular.
3. Vá em **Produto & IA**:
   - Preencha os dados do seu produto (preço, entrega, benefícios, dúvidas) e teste no **Simulador de Atendimento**.
4. Pode desligar seu computador — o container fica rodando 24/7 com reconexão automática (`restart: unless-stopped`) e todos os leads/sessões salvos na pasta `./data`.

---

## Dicas de Segurança Anti-Bloqueio no WhatsApp
- Use o **Remarketing Manual** apenas para leads que realmente já conversaram com você.
- Mantenha o intervalo aleatório entre **10s e 20s** (ou maior para listas maiores).
- Evite enviar centenas de mensagens de uma só vez em um número recém-criado; comece com lotes pequenos (10–30 pessoas).
