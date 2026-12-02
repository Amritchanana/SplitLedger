import { Client, LocalAuth, Message } from 'whatsapp-web.js';
import QRCode from 'qrcode';
import terminalQr from 'qrcode-terminal';
import { randomUUID } from 'crypto';
import { rm } from 'fs/promises';
import path from 'path';
import { processIncomingMessage } from '../controllers/webhook.controller';
import { claimMessage, finishMessage, getState, BotState } from './whatsappState';
import { redis } from '../db';

export type WhatsAppConnectionStatus = 'DISCONNECTED' | 'INITIALIZING' | 'QR_READY' | 'AUTHENTICATED' | 'READY' | 'ERROR';
export interface WhatsAppBotInfo { phone?: string; name?: string; pushname?: string; }
export interface WhatsAppStatusPayload { status: WhatsAppConnectionStatus; qrCode: string | null; botInfo: WhatsAppBotInfo | null; error: string | null; updatedAt: string; qrExpiresAt: string | null; autoLogoutAt: string | null; }
interface WhatsAppManagerOptions { qrTimeoutMs?: number; idleLogoutMs?: number; }
const LAST_ACTIVITY_KEY = 'whatsapp:lastBotActivityAt';
const DEFAULT_QR_TIMEOUT_MS = 2 * 60 * 1000;
const DEFAULT_IDLE_LOGOUT_MS = 3 * 24 * 60 * 60 * 1000;
function durationFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1000) throw new Error(`${name} must be a whole number of at least 1000 milliseconds`);
  return value;
}
function describeDuration(milliseconds: number): string {
  const minutes = Math.ceil(milliseconds / 60000);
  return minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`;
}
const BOT_SIGNATURE = '\u200B';
const queues = new Map<string, Promise<void>>();
let queuedMessages = 0;
async function timeout<T>(promise: Promise<T>, ms = 8000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('WhatsApp operation timed out')), ms); })]); }
  finally { clearTimeout(timer!); }
}
export async function resolvePhone(client: Client, id: string): Promise<string | null> {
  if (!id) return null;
  if (/@(c\.us|s\.whatsapp\.net)$/.test(id)) {
    const number = id.replace(/:\d+@.*$/, '').replace(/@.*$/, '');
    return /^[1-9]\d{7,14}$/.test(number) ? number : null;
  }
  if (!id.endsWith('@lid')) return null;
  try {
    const records = await timeout(client.getContactLidAndPhone([id]));
    const mapped = records.find(record => record.lid === id)?.pn;
    if (mapped && !mapped.endsWith('@lid')) return resolvePhone(client, mapped);
  } catch { /* unresolved LIDs must never become phone numbers */ }
  return null;
}
export class WhatsAppManager {
  private client: Client | null = null;
  private authStrategy: LocalAuth | null = null;
  private status: WhatsAppConnectionStatus = 'DISCONNECTED';
  private qrCodeDataUrl: string | null = null;
  private botInfo: WhatsAppBotInfo | null = null;
  private lastError: string | null = null;
  private generation = 0;
  private isConnecting = false;
  private qrTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private qrExpiresAt: number | null = null;
  private autoLogoutAt: number | null = null;
  private readonly qrTimeoutMs: number;
  private readonly idleLogoutMs: number;

  constructor(options: WhatsAppManagerOptions = {}) {
    this.qrTimeoutMs = options.qrTimeoutMs ?? durationFromEnv('WHATSAPP_QR_TIMEOUT_MS', DEFAULT_QR_TIMEOUT_MS);
    this.idleLogoutMs = options.idleLogoutMs ?? durationFromEnv('WHATSAPP_IDLE_LOGOUT_MS', DEFAULT_IDLE_LOGOUT_MS);
  }

  public getStatus(): WhatsAppStatusPayload {
    return {
      status: this.status,
      qrCode: this.qrCodeDataUrl,
      botInfo: this.botInfo,
      error: this.lastError,
      updatedAt: new Date().toISOString(),
      qrExpiresAt: this.qrExpiresAt ? new Date(this.qrExpiresAt).toISOString() : null,
      autoLogoutAt: this.autoLogoutAt ? new Date(this.autoLogoutAt).toISOString() : null
    };
  }
  public getClient() { return this.client; }
  private clearQrTimer() {
    if (this.qrTimer) clearTimeout(this.qrTimer);
    this.qrTimer = null;
    this.qrExpiresAt = null;
  }
  private clearIdleTimer() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.autoLogoutAt = null;
  }
  private async getLastActivityAt(): Promise<number | null> {
    const stored = await redis.get(LAST_ACTIVITY_KEY);
    if (stored === null) return null;
    const timestamp = Number(stored);
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
      console.warn('Invalid WhatsApp activity timestamp; clearing it.');
      await redis.del(LAST_ACTIVITY_KEY);
      return null;
    }
    return timestamp;
  }
  private async removeExpiredLocalSession() {
    const lastActivityAt = await this.getLastActivityAt();
    if (lastActivityAt === null || Date.now() - lastActivityAt < this.idleLogoutMs) return;
    const profilePath = path.resolve(process.cwd(), '.wwebjs_auth', 'session-hisaabkaro-bot');
    await rm(profilePath, { recursive: true, force: true, maxRetries: 4 });
    await redis.del(LAST_ACTIVITY_KEY);
    console.info(`Removed an expired WhatsApp session profile after ${describeDuration(this.idleLogoutMs)} without bot activity.`);
  }
  private scheduleIdleLogout(lastActivityAt: number, generation: number) {
    this.clearIdleTimer();
    this.autoLogoutAt = lastActivityAt + this.idleLogoutMs;
    const remaining = Math.max(0, this.autoLogoutAt - Date.now());
    this.idleTimer = setTimeout(() => {
      if (generation !== this.generation || this.status !== 'READY') return;
      if (Date.now() < this.autoLogoutAt!) {
        this.scheduleIdleLogout(lastActivityAt, generation);
        return;
      }
      void this.disconnect(true).then(() => {
        if (!this.lastError) this.lastError = `WhatsApp was logged out after ${describeDuration(this.idleLogoutMs)} without bot activity.`;
      }).catch(error => {
        const detail = error instanceof Error ? error.message : String(error);
        this.lastError = `Automatic WhatsApp logout failed: ${detail.slice(0, 200)}`;
        console.error(this.lastError);
      });
    }, remaining);
    this.idleTimer.unref?.();
  }
  private async recordBotActivity() {
    const timestamp = Date.now();
    await redis.set(LAST_ACTIVITY_KEY, String(timestamp));
    this.scheduleIdleLogout(timestamp, this.generation);
  }
  private async onReady(client: Client, generation: number, isCurrent: () => boolean) {
    try {
      const lastActivityAt = await this.getLastActivityAt();
      if (!isCurrent()) return;
      const activityAt = lastActivityAt ?? Date.now();
      if (lastActivityAt === null) await redis.set(LAST_ACTIVITY_KEY, String(activityAt));
      if (!isCurrent()) return;
      this.clearQrTimer();
      this.status = 'READY';
      this.isConnecting = false;
      this.qrCodeDataUrl = null;
      this.botInfo = { phone: client.info?.wid?.user, name: client.info?.pushname || 'Bot', pushname: client.info?.pushname };
      if (!process.env.WHATSAPP_OPERATOR_PHONE && /^[1-9]\d{7,14}$/.test(client.info?.wid?.user || '')) {
        process.env.WHATSAPP_OPERATOR_PHONE = client.info.wid.user;
      }
      this.scheduleIdleLogout(activityAt, generation);
      console.log('WhatsApp bot ready');
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`Unable to establish WhatsApp idle logout: ${detail.slice(0, 240)}`);
      this.status = 'ERROR';
      this.lastError = 'Unable to establish WhatsApp idle logout. Check Redis, then reconnect.';
      this.clearQrTimer();
      this.isConnecting = false;
      try { await client.destroy(); } catch { /* browser already stopped */ }
      if (isCurrent()) {
        this.client = null;
        this.authStrategy = null;
        ++this.generation;
      }
    }
  }
  public async sendVerificationCode(phone: string, code: string) {
    if (this.status !== 'READY' || !this.client) throw new Error('WhatsApp is not ready');
    const id = await timeout(this.client.getNumberId(phone));
    if (!id) throw new Error('Number is not registered with WhatsApp');
    await timeout(this.client.sendMessage(id._serialized, 'Your SplitLedger verification code is ' + code + '. It expires in 5 minutes. Do not share it.' + BOT_SIGNATURE));
  }
  public async connect(): Promise<WhatsAppStatusPayload> {
    if (this.isConnecting || ['READY', 'AUTHENTICATED'].includes(this.status)) return this.getStatus();
    this.isConnecting = true;
    this.status = 'INITIALIZING'; this.lastError = null;
    const generation = ++this.generation;
    this.clearQrTimer();
    this.clearIdleTimer();
    const old = this.client; this.client = null;
    if (old) { try { await old.destroy(); } catch { /* previous browser already stopped */ } }
    try {
      await this.removeExpiredLocalSession();
      if (generation !== this.generation) return this.getStatus();
      const authStrategy = new LocalAuth({ clientId: 'hisaabkaro-bot', dataPath: path.resolve(process.cwd(), '.wwebjs_auth') });
      const clientOptions = {
        authStrategy,
        authTimeoutMs: 120000,
        puppeteer: { headless: true, args: process.env.CHROMIUM_NO_SANDBOX === 'true' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [] }
      };
      const client = new Client(clientOptions);
      if (generation !== this.generation) { await client.destroy(); return this.getStatus(); }
      this.client = client;
      this.authStrategy = authStrategy;
      const current = () => generation === this.generation && this.client === client;
      let cleanupTask: Promise<void> | null = null;
      const initializationFailed = (error: unknown) => {
        if (!current()) return Promise.resolve();
        if (cleanupTask) return cleanupTask;
        const detail = (error instanceof Error ? error.message : String(error)).slice(0, 240);
        console.error(`WhatsApp initialization failed: ${detail}`);
        this.status = 'ERROR';
        this.lastError = `WhatsApp initialization failed: ${detail}`;
        this.qrCodeDataUrl = null;
        this.clearQrTimer();
        cleanupTask = (async () => {
          try { await client.destroy(); }
          catch (cleanupError) {
            const cleanupDetail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
            console.warn(`WhatsApp browser cleanup failed: ${cleanupDetail.slice(0, 240)}`);
          } finally {
            if (current()) {
              this.client = null;
              this.authStrategy = null;
              ++this.generation;
              this.isConnecting = false;
            }
          }
        })();
        return cleanupTask;
      };
      client.on('qr', (code: string) => {
        if (!current()) return;
        if (!this.qrTimer) {
          this.qrExpiresAt = Date.now() + this.qrTimeoutMs;
          this.qrTimer = setTimeout(() => {
            if (!current() || ['AUTHENTICATED', 'READY'].includes(this.status)) return;
            void this.disconnect(true).then(() => {
              this.lastError = 'QR code expired. Click Connect WhatsApp to generate a new one.';
            }).catch(error => {
              const detail = error instanceof Error ? error.message : String(error);
              this.lastError = `Unable to clean up the expired WhatsApp session: ${detail.slice(0, 200)}`;
              console.error(this.lastError);
            });
          }, this.qrTimeoutMs);
          this.qrTimer.unref?.();
        }
        void QRCode.toDataURL(code, { margin: 2, width: 280 }).then(url => {
          if (!current()) return;
          this.qrCodeDataUrl = url; this.status = 'QR_READY';
          // Bootstrap remains local: public API never exposes a QR or accepts an operator claim.
          if (process.env.WHATSAPP_TERMINAL_QR === 'true') terminalQr.generate(code, { small: true });
        }).catch(() => { if (current()) this.lastError = 'Unable to render QR. Please reconnect.'; });
      });
      client.on('authenticated', () => {
        if (!current()) return;
        this.clearQrTimer();
        this.status = 'AUTHENTICATED';
        this.qrCodeDataUrl = null;
      });
      client.on('ready', () => {
        if (!current()) return;
        void this.onReady(client, generation, current);
      });
      client.on('auth_failure', () => {
        if (!current()) return;
        void initializationFailed(new Error('Authentication failed. Reconnect and scan a fresh QR.'));
      });
      client.on('error', initializationFailed);
      client.on('disconnected', () => {
        if (!current()) return;
        this.clearQrTimer();
        this.clearIdleTimer();
        this.status = 'DISCONNECTED'; this.botInfo = null; this.qrCodeDataUrl = null;
        this.authStrategy = null;
        this.isConnecting = true;
        void client.destroy().catch(cleanupError => {
          const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
          console.warn(`WhatsApp browser cleanup failed: ${detail.slice(0, 240)}`);
        }).finally(() => {
          if (current()) {
            this.client = null;
            ++this.generation;
            this.isConnecting = false;
          }
        });
      });
      client.on('message_create', (message: Message) => {
        if (!current()) return;
        // Queue by chat so membership synchronization and follow-up state cannot race locally.
        const key = String(message.id?.remote || message.from || '');
        if (queuedMessages >= 200 || (message.body?.length || 0) > 4000) return;
        queuedMessages++;
        const previous = queues.get(key) || Promise.resolve();
        const next = previous.then(() => this.handleMessage(client, message)).catch(() => { console.warn('WhatsApp processing unavailable; no message content logged.'); });
        queues.set(key, next);
        void next.finally(() => { queuedMessages--; if (queues.get(key) === next) queues.delete(key); });
      });
      void timeout(client.initialize(), Math.max(240000, this.qrTimeoutMs + 120000)).catch(initializationFailed);
    } catch (error) {
      if (generation === this.generation) {
        const detail = (error instanceof Error ? error.message : String(error)).slice(0, 240);
        console.error(`Unable to start WhatsApp browser: ${detail}`);
        this.status = 'ERROR';
        this.lastError = `Unable to start WhatsApp browser: ${detail}`;
        this.isConnecting = false;
      }
    }
    return this.getStatus();
  }
  public async disconnect(clearSession = true): Promise<WhatsAppStatusPayload> {
    ++this.generation;
    const client = this.client; this.client = null;
    const authStrategy = this.authStrategy; this.authStrategy = null;
    this.clearQrTimer();
    this.clearIdleTimer();
    this.status = 'DISCONNECTED'; this.qrCodeDataUrl = null; this.botInfo = null; this.isConnecting = false; this.lastError = null;
    if (client) {
      let logoutError: unknown;
      if (clearSession) {
        const browser = client.pupBrowser as (NonNullable<Client['pupBrowser']> & { isConnected?: () => boolean }) | undefined;
        if (browser && typeof browser.isConnected !== 'function') {
          // whatsapp-web.js calls this removed Puppeteer method after Browser.close() has already completed.
          browser.isConnected = () => false;
        }
        try { await timeout(client.logout(), 5000); } catch (error) { logoutError = error; }
      }
      try { await timeout(client.destroy(), 5000); } catch { /* browser already closed */ }
      if (clearSession && authStrategy) {
        try { await authStrategy.logout(); }
        catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new Error(`Could not remove the WhatsApp session profile: ${detail}`);
        }
      }
      if (logoutError) {
        const detail = logoutError instanceof Error ? logoutError.message : String(logoutError);
        console.warn(`WhatsApp remote logout failed; local session profile was removed: ${detail.slice(0, 200)}`);
        this.lastError = 'WhatsApp logout could not be confirmed remotely. The local profile was removed; check Linked Devices on your phone.';
      }
    }
    if (clearSession) await redis.del(LAST_ACTIVITY_KEY);
    return this.getStatus();
  }
  private async groupSnapshot(client: Client, chatId: string): Promise<{ name?: string; ids: string[] }> {
    try {
      const chat: any = await timeout(client.getChatById(chatId));
      if (chat?.isGroup && Array.isArray(chat.participants) && chat.participants.length) return { name: chat.name, ids: chat.participants.map((p: any) => p.id?._serialized).filter(Boolean) };
    } catch { /* avoid getChatModel, whose LID conversion can fail inside WhatsApp Web */ }
    const snapshot = await timeout(client.pupPage!.evaluate(async (id: string) => {
      const browser = globalThis as any;
      const chat = await browser.WWebJS.getChat(id, { getAsModel: false });
      const metadata = chat?.groupMetadata;
      const models = metadata?.participants?.getModelsArray?.() || metadata?.participants?.models;
      if (!Array.isArray(models) || !models.length) return null;
      return { name: chat.name || chat.formattedTitle, ids: models.map((p: any) => p.id?._serialized).filter(Boolean) };
    }, chatId));
    if (!snapshot?.ids?.length || snapshot.ids.length > 200) throw new Error('Group members unavailable or group exceeds the 200-member limit');
    return snapshot;
  }
  private async handleMessage(client: Client, message: Message): Promise<void> {
    if (!message.body?.trim() || message.body.includes(BOT_SIGNATURE) || message.body.length > 4000) return;
    const chatId = String(message.id?.remote || (message.fromMe ? message.to : message.from) || '');
    if (!chatId || !/@(g\.us|lid|c\.us)$/.test(chatId)) return;
    const senderId = message.fromMe ? client.info?.wid?._serialized : message.author || message.from;
    if (!senderId) return;
    const addressed = /(^|\s)@bot\b/i.test(message.body) || /^\/(bot|split|balance|settle|help|cancel|confirm)\b/i.test(message.body.trim());
    // Ignore normal traffic before contacts, chat metadata, logging, and database writes.
    if (!addressed && (await getState(chatId, senderId)).state === BotState.IDLE) return;
    const messageId = message.id?._serialized || message.id?.id;
    if (!messageId) return;
    const token = randomUUID();
    const lock = 'bot_lock:' + chatId;
    if (!(await redis.set(lock, token, { NX: true, EX: 120 }))) return;
    let claimed = false, succeeded = false;
    const renew = setInterval(() => { void redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('EXPIRE', KEYS[1], 120) end return 0", { keys: [lock], arguments: [token] }).catch(() => {}); }, 30000);
    try {
      if (!(await claimMessage(messageId, token))) return;
      claimed = true;
      const count = await redis.incr('bot_quota:' + senderId);
      if (count === 1) await redis.expire('bot_quota:' + senderId, 60);
      if (count > 20) { succeeded = true; return; }
      const senderPhone = await resolvePhone(client, senderId);
      if (!senderPhone) { await message.reply('I could not verify your WhatsApp phone identity. No expense was recorded. Reconnect and retry.' + BOT_SIGNATURE); succeeded = true; return; }
      let participants: Array<{ phone: string; name: string }> = [], chatName: string | undefined;
      const reply = async (text: string) => {
        try { await timeout(message.reply(text.slice(0, 12000) + BOT_SIGNATURE)); }
        catch { await timeout(client.sendMessage(chatId, text.slice(0, 12000) + BOT_SIGNATURE)); }
      };
      if (chatId.endsWith('@g.us')) {
        try {
          const snapshot = await this.groupSnapshot(client, chatId);
          chatName = snapshot.name;
          if (snapshot.ids.length > 200) throw new Error('Group too large');
          // Resolve in bounded batches to avoid launching hundreds of browser evaluations.
          for (let i = 0; i < snapshot.ids.length; i += 8) {
            const batch = await Promise.all(snapshot.ids.slice(i, i + 8).map(async id => {
              const phone = await resolvePhone(client, id);
              if (!phone) throw new Error('Unresolved group identity');
              let name = phone;
              try { const contact = await timeout(client.getContactById(id)); name = contact.name || contact.pushname || phone; } catch { /* phone is a safe label */ }
              return { phone, name };
            }));
            participants.push(...batch);
          }
          participants = [...new Map(participants.map(p => [p.phone, p])).values()];
          if (!participants.some(p => p.phone === senderPhone)) throw new Error('Sender not in group');
        } catch {
          await reply('I could not verify every group member from WhatsApp. Nothing was recorded. Reconnect the bot and try again.'); succeeded = true; return;
        }
      }
      let contactName = participants.find(p => p.phone === senderPhone)?.name || senderPhone;
      if (contactName === senderPhone) {
        try { const contact = await timeout(client.getContactById(senderId)); contactName = contact.name || contact.pushname || senderPhone; } catch { /* verified number remains usable */ }
      }
      await processIncomingMessage(senderPhone, message.body, contactName, chatId, reply, participants, chatName, { senderId, messageId, membersComplete: chatId.endsWith('@g.us') });
      await this.recordBotActivity();
      succeeded = true;
    } catch {
      try { await message.reply('The service is temporarily unavailable. Please retry; existing records will not be duplicated.' + BOT_SIGNATURE); } catch { /* delivery unavailable */ }
      console.warn('WhatsApp command failed; message content and identifiers were not logged.');
    } finally {
      clearInterval(renew);
      try {
        if (claimed) await finishMessage(messageId, token, succeeded);
        await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", { keys: [lock], arguments: [token] });
      } catch { /* locks expire; never leak an unhandled promise */ }
    }
  }
}
export const whatsappManager = new WhatsAppManager();
