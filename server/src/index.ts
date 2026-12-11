import dns from 'node:dns';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Avoid IPv6 "fetch failed" timeouts on Windows / residential ISPs
dns.setDefaultResultOrder('ipv4first');
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { CONFIG } from './config.js';
import { initDatabase } from './db/database.js';
import { verifyAuthToken } from './auth.js';
import { createApiRouter } from './routes/api.js';
import { whatsappService } from './whatsapp/whatsappService.js';
import { remarketingService } from './services/remarketingService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDatabase();

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: { origin: '*' },
});

// Authenticate Socket.IO clients
io.use((socket, next) => {
  const token = socket.handshake.auth?.token as string | undefined;
  if (!verifyAuthToken(token)) {
    next(new Error('unauthorized'));
    return;
  }
  next();
});

io.on('connection', (socket) => {
  socket.emit('whatsapp:status', whatsappService.getState());
});

// Forward WhatsApp & Remarketing events to connected admin panels
whatsappService.on('status', (state) => {
  io.emit('whatsapp:status', state);
});

whatsappService.on('message', (payload) => {
  io.emit('message:new', payload);
});

whatsappService.on('ai_error', (payload) => {
  io.emit('ai:error', payload);
});

remarketingService.on('update', (payload) => {
  io.emit('remarketing:update', payload);
});

remarketingService.on('message', (payload) => {
  io.emit('message:new', payload);
});

app.use('/api', createApiRouter(io));

// Serve built React frontend in production
const webDistCandidates = [
  path.resolve(__dirname, '../../web/dist'),
  path.resolve(process.cwd(), 'web/dist'),
  path.resolve(process.cwd(), '../web/dist'),
];
const webDistDir = webDistCandidates.find((dir) =>
  fs.existsSync(path.join(dir, 'index.html'))
);

if (webDistDir) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

server.listen(CONFIG.port, () => {
  console.log(`[ZapCRM IA] Servidor rodando em http://localhost:${CONFIG.port}`);
  console.log(`[ZapCRM IA] Banco de dados: ${CONFIG.dbPath}`);

  if (whatsappService.hasSavedSession()) {
    console.log('[ZapCRM IA] Sessão WhatsApp encontrada. Reconectando automaticamente...');
    whatsappService.connect().catch(() => {});
  }
});
