import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { config } from './config';
import { testDbConnection } from './db/client';
import evalRouter from './routes/eval';
import whatsappRouter from './routes/whatsapp';
import opsRouter from './routes/ops';
import voiceRouter from './routes/voice';
import './jobs/reminder'; // start BullMQ workers

const app = express();
const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());

// ── Health check ──────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Routes ────────────────────────────────────────────────────────────────
app.use('/api/eval', evalRouter);
app.use('/api/whatsapp', whatsappRouter);
app.use('/api/ops', opsRouter);
app.use('/api/voice', voiceRouter);

// ── Global error handler ──────────────────────────────────────────────────
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[Server Error]', err.message);
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

// ── WebSocket (real-time ops console updates) ─────────────────────────────
io.on('connection', (socket) => {
  console.log('[Socket.IO] Ops client connected:', socket.id);
  socket.on('disconnect', () => {
    console.log('[Socket.IO] Ops client disconnected:', socket.id);
  });
});

export { io };

// ── Start ─────────────────────────────────────────────────────────────────
async function bootstrap() {
  const dbOk = await testDbConnection();
  if (!dbOk) {
    console.error('[Server] Database not reachable. Run: createdb dellivery_ndr');
    console.error('[Server] Then run: npm run db:setup');
  }

  httpServer.listen(config.port, () => {
    console.log(`\n[Server] Running on http://localhost:${config.port}`);
    console.log(`[Server] Eval mode: ${config.evalMode}`);
    console.log(`[Server] Endpoints:`);
    console.log(`  GET  /health`);
    console.log(`  POST /api/eval/conversations`);
    console.log(`  POST /api/eval/conversations/:id/messages`);
    console.log(`  GET  /api/whatsapp/webhook  (Meta verification)`);
    console.log(`  POST /api/whatsapp/webhook  (Incoming messages)`);
    console.log(`  GET  /api/ops/conversations`);
    console.log(`  GET  /api/ops/metrics`);
    console.log(`  GET  /api/ops/timeline/:awb\n`);
  });
}

bootstrap();
