import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  clients: [] as Array<any>,
  initialize: undefined as (() => Promise<void>) | undefined,
  destroy: undefined as (() => Promise<void>) | undefined
}));
const originalTerminalQr = process.env.WHATSAPP_TERMINAL_QR;

vi.mock('whatsapp-web.js', () => ({
  Client: class {
    options: unknown;
    handlers = new Map<string, (...args: unknown[]) => void>();
    initialize = vi.fn(() => state.initialize ? state.initialize() : Promise.resolve());
    destroy = vi.fn(() => state.destroy ? state.destroy() : Promise.resolve());
    logout = vi.fn(() => Promise.resolve());
    constructor(options: unknown) {
      this.options = options;
      state.clients.push(this);
    }
    on(event: string, handler: (...args: unknown[]) => void) {
      this.handlers.set(event, handler);
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      this.handlers.get(event)?.(...args);
    }
  },
  LocalAuth: class {
    logout = vi.fn(() => Promise.resolve());
    constructor(_options: unknown) {}
  }
}));

vi.mock('../src/controllers/webhook.controller', () => ({ processIncomingMessage: vi.fn() }));
vi.mock('../src/db', () => ({ redis: {
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn().mockResolvedValue('OK'),
  del: vi.fn().mockResolvedValue(1)
} }));
vi.mock('../src/services/whatsappState', () => ({
  claimMessage: vi.fn(), finishMessage: vi.fn(), getState: vi.fn(), BotState: {}
}));

import { WhatsAppManager } from '../src/services/whatsappManager';

describe('WhatsApp initialization', () => {
  beforeEach(() => {
    state.clients.length = 0;
    state.initialize = undefined;
    state.destroy = undefined;
  });

  afterEach(() => {
    if (originalTerminalQr === undefined) delete process.env.WHATSAPP_TERMINAL_QR;
    else process.env.WHATSAPP_TERMINAL_QR = originalTerminalQr;
    vi.restoreAllMocks();
  });

  it('keeps the supported WhatsApp client browser user-agent default', async () => {
    const manager = new WhatsAppManager();
    await manager.connect();

    expect(state.clients[0].options.userAgent).not.toBe(false);
    expect(state.clients[0].options.authTimeoutMs).toBe(120000);
  });

  it('publishes the QR data URL for the frontend when WhatsApp emits a QR', async () => {
    process.env.WHATSAPP_TERMINAL_QR = 'false';
    const manager = new WhatsAppManager();
    await manager.connect();

    state.clients[0].emit('qr', 'test-qr-code');

    await vi.waitFor(() => expect(manager.getStatus()).toMatchObject({ status: 'QR_READY' }));
    expect(manager.getStatus().qrCode).toMatch(/^data:image\/png;base64,/);
  });

  it('surfaces the browser initialization error and cleans up the failed client', async () => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    state.initialize = () => Promise.reject(new Error('Chromium could not load WhatsApp Web'));
    const manager = new WhatsAppManager();
    await manager.connect();

    await vi.waitFor(() => expect(manager.getStatus()).toMatchObject({
      status: 'ERROR',
      error: 'WhatsApp initialization failed: Chromium could not load WhatsApp Web'
    }));

    expect(logError).toHaveBeenCalledWith('WhatsApp initialization failed: Chromium could not load WhatsApp Web');
    expect(state.clients[0].destroy).toHaveBeenCalledOnce();
  });

  it('stops and clears a QR session when it is not scanned before expiry', async () => {
    process.env.WHATSAPP_TERMINAL_QR = 'false';
    const manager = new WhatsAppManager({ qrTimeoutMs: 1000, idleLogoutMs: 1000 });
    await manager.connect();
    state.clients[0].emit('qr', 'test-qr-code');

    await vi.waitFor(() => expect(manager.getStatus()).toMatchObject({ status: 'QR_READY' }));
    expect(manager.getStatus().qrExpiresAt).not.toBeNull();
    await new Promise(resolve => setTimeout(resolve, 1100));
    await vi.waitFor(() => expect(manager.getStatus()).toMatchObject({
      status: 'DISCONNECTED',
      error: 'QR code expired. Click Connect WhatsApp to generate a new one.'
    }));

    expect(state.clients[0].logout).toHaveBeenCalledOnce();
    expect(state.clients[0].destroy).toHaveBeenCalledOnce();
  });

  it('logs out after the inactivity deadline and reports the automatic logout', async () => {
    const manager = new WhatsAppManager({ qrTimeoutMs: 1000, idleLogoutMs: 1000 });
    await manager.connect();
    state.clients[0].info = { wid: { user: '919000000000' }, pushname: 'Portfolio Bot' };
    state.clients[0].emit('ready');

    await vi.waitFor(() => expect(manager.getStatus()).toMatchObject({ status: 'READY' }));
    expect(manager.getStatus().autoLogoutAt).not.toBeNull();
    await new Promise(resolve => setTimeout(resolve, 1100));
    await vi.waitFor(() => expect(manager.getStatus()).toMatchObject({
      status: 'DISCONNECTED',
      error: 'WhatsApp was logged out after 1 minutes without bot activity.'
    }));

    expect(state.clients[0].logout).toHaveBeenCalledOnce();
    expect(state.clients[0].destroy).toHaveBeenCalledOnce();
  });

  it('supports WhatsApp logout when Puppeteer no longer provides Browser.isConnected', async () => {
    const manager = new WhatsAppManager();
    await manager.connect();
    const browser = { close: vi.fn().mockResolvedValue(undefined) };
    state.clients[0].pupBrowser = browser;
    state.clients[0].logout.mockImplementation(async () => {
      await browser.close();
      if (browser.isConnected()) throw new Error('Browser should already be closed');
    });

    await expect(manager.disconnect(true)).resolves.toMatchObject({ status: 'DISCONNECTED', error: null });
    expect(browser.close).toHaveBeenCalledOnce();
    expect(browser.isConnected()).toBe(false);
    expect(state.clients[0].destroy).toHaveBeenCalledOnce();
  });

  it('does not start a retry until the previous browser profile has been released', async () => {
    let finishCleanup!: () => void;
    state.initialize = () => Promise.reject(new Error('Initialization failed'));
    state.destroy = () => new Promise(resolve => { finishCleanup = resolve; });
    const manager = new WhatsAppManager();

    await manager.connect();
    await vi.waitFor(() => expect(manager.getStatus().status).toBe('ERROR'));
    await manager.connect();
    expect(state.clients).toHaveLength(1);

    finishCleanup();
    await vi.waitFor(() => expect((manager as any).isConnecting).toBe(false));
    state.initialize = undefined;
    await manager.connect();
    expect(state.clients).toHaveLength(2);
    await manager.disconnect(false);
  });
});
