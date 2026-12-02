import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import apiRoutes from './routes/index.routes';
import { prisma, redis } from './db';
import { whatsappManager } from './services/whatsappManager';
import { getAppSecret, getTrustProxySetting } from './config/security';
import { errorHandler, HttpError } from './utils/http';
export { prisma, redis } from './db';

export const app = express();
const origins = (process.env.APP_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(value => value.trim()).filter(Boolean);
app.disable('x-powered-by');
app.set('trust proxy', getTrustProxySetting(process.env.TRUST_PROXY));
app.set('json replacer', (key: string, value: unknown) => ['password', 'whatsapp_id', 'verified_at', 'guest_key'].includes(key) ? undefined : value);
app.use(cors({ origin: (origin, callback) => callback(null, !origin || origins.includes(origin)), credentials: true }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    if (req.headers.origin && !origins.includes(req.headers.origin)) return next(new HttpError(403, 'Origin not allowed'));
    if (req.headers['x-splitledger-client'] !== 'web') return next(new HttpError(403, 'Missing request protection header'));
    if (!req.is('application/json')) return next(new HttpError(415, 'Use application/json'));
  }
  next();
});
app.use(express.json({ limit: '32kb', strict: true }));
app.use('/api', apiRoutes);
app.get('/api/health', (_req, res) => res.status(redis.isReady ? 200 : 503).json({ ready: redis.isReady }));
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);

let httpServer: ReturnType<typeof app.listen> | undefined;
let shuttingDown = false;
async function start() {
  getAppSecret();
  if (process.env.NODE_ENV === 'production' && !process.env.APP_ORIGINS) throw new Error('APP_ORIGINS must be configured in production');
  if (process.env.NODE_ENV === 'production' && (!origins.every(origin => /^https:\/\//.test(origin)) || !/^[1-9]\d{7,14}$/.test(process.env.WHATSAPP_OPERATOR_PHONE || ''))) throw new Error('Configure HTTPS APP_ORIGINS and WHATSAPP_OPERATOR_PHONE in production');
  await prisma.$connect();
  await redis.connect();
  httpServer = app.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.log('Backend ready'));
  if (process.env.WHATSAPP_AUTO_CONNECT === 'true') await whatsappManager.connect();
}
export async function shutdown(signal: string, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal}: stopping backend`);
  const forcedExit = setTimeout(() => process.exit(exitCode || 1), 10000);
  forcedExit.unref();
  await new Promise<void>(resolve => httpServer ? httpServer.close(() => resolve()) : resolve());
  try { await whatsappManager.disconnect(false); } catch { /* best-effort browser shutdown */ }
  try { if (redis.isOpen) await redis.quit(); } catch { /* already disconnected */ }
  await prisma.$disconnect();
  clearTimeout(forcedExit);
  process.exitCode = exitCode;
}
if (process.env.NODE_ENV !== 'test') {
  start().catch(() => { console.error('Startup failed. Check database, Redis, and required environment configuration.'); void shutdown('startup failure', 1); });
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('uncaughtException', () => { console.error('Fatal exception; stopping safely'); void shutdown('fatal exception', 1); });
  process.once('unhandledRejection', () => { console.error('Unhandled async failure; stopping safely'); void shutdown('unhandled rejection', 1); });
}
