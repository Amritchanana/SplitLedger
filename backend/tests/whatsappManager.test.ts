vi.mock('../src/controllers/webhook.controller', () => ({ processIncomingMessage: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../src/db', () => ({ redis: { set: vi.fn(), eval: vi.fn().mockResolvedValue(1), incr: vi.fn(), expire: vi.fn() } }));
vi.mock('../src/services/whatsappState', () => ({
  claimMessage: vi.fn().mockResolvedValue(true), finishMessage: vi.fn().mockResolvedValue(undefined),
  getState: vi.fn(), BotState: { IDLE: 'IDLE' }
}));
import { WhatsAppManager, resolvePhone } from '../src/services/whatsappManager';
import { processIncomingMessage } from '../src/controllers/webhook.controller';
import { redis } from '../src/db';
import { getState } from '../src/services/whatsappState';

describe('WhatsApp input isolation and metadata recovery', () => {
  let manager: WhatsAppManager;
  beforeEach(() => {
    vi.clearAllMocks(); manager = new WhatsAppManager();
    (redis.set as import('vitest').Mock).mockResolvedValue('OK'); (redis.incr as import('vitest').Mock).mockResolvedValue(1);
    (redis.expire as import('vitest').Mock).mockResolvedValue(true); (getState as import('vitest').Mock).mockResolvedValue({ state: 'IDLE' });
  });
  function fixtures(chatId = '12345@lid') {
    return {
      client: {
        info: { wid: { user: '919000000000', _serialized: '919000000000@c.us' } },
        getChatById: vi.fn().mockResolvedValue({ isGroup: true, name: 'Trip', participants: [{ id: { _serialized: '919000000000@c.us' } }] }),
        getContactById: vi.fn().mockResolvedValue({ name: 'Amrit' }),
        getContactLidAndPhone: vi.fn().mockResolvedValue([{ lid: '12345@lid', pn: '919000000000@c.us' }]),
        pupPage: { evaluate: vi.fn().mockResolvedValue({ name: 'Trip', ids: ['919000000000@c.us'] }) }
      },
      message: { body: '@bot help', fromMe: true, id: { remote: chatId, _serialized: 'test-id' }, getChat: vi.fn(), reply: vi.fn().mockResolvedValue({}) }
    };
  }
  it('ignores ordinary incoming messages before any chat/contact lookup or claim', async () => {
    const { client, message } = fixtures('12345@g.us'); message.body = 'AI agents'; message.fromMe = false;
    (message as any).from = '12345@g.us'; (message as any).author = '12345@lid';
    await (manager as any).handleMessage(client, message);
    expect(redis.set).not.toHaveBeenCalled(); expect(client.getChatById).not.toHaveBeenCalled(); expect(processIncomingMessage).not.toHaveBeenCalled();
  });
  it('does not fetch direct chat metadata', async () => {
    const { client, message } = fixtures(); await (manager as any).handleMessage(client, message);
    expect(client.getChatById).not.toHaveBeenCalled();
    expect(processIncomingMessage).toHaveBeenCalledWith('919000000000', '@bot help', 'Amrit', '12345@lid', expect.any(Function), [], undefined, expect.objectContaining({ senderId: '919000000000@c.us' }));
    expect(redis.set).toHaveBeenCalledWith('whatsapp:lastBotActivityAt', expect.any(String));
  });
  it('recovers group metadata through a raw snapshot if getChatById fails', async () => {
    const { client, message } = fixtures('12345@g.us'); client.getChatById.mockRejectedValue(new Error('r: r'));
    await (manager as any).handleMessage(client, message);
    expect(client.pupPage.evaluate).toHaveBeenCalledTimes(1); expect(message.getChat).not.toHaveBeenCalled();
    expect(processIncomingMessage).toHaveBeenCalledWith('919000000000', '@bot help', 'Amrit', '12345@g.us', expect.any(Function), [{ phone: '919000000000', name: 'Amrit' }], 'Trip', expect.objectContaining({ membersComplete: true }));
  });
  it('refuses to process an incomplete group instead of silently using one person', async () => {
    const { client, message } = fixtures('12345@g.us');
    client.getChatById.mockRejectedValue(new Error('r')); client.pupPage.evaluate.mockResolvedValue(null as any);
    await (manager as any).handleMessage(client, message);
    expect(processIncomingMessage).not.toHaveBeenCalled();
    expect(message.reply).toHaveBeenCalledWith(expect.stringContaining('Nothing was recorded'));
  });
  it('never treats an unresolved LID as a phone number', async () => {
    const { client } = fixtures(); client.getContactLidAndPhone.mockRejectedValue(new Error('unavailable'));
    expect(await resolvePhone(client as any, '12345@lid')).toBeNull();
  });
  it('maps an incoming LID to its actual telephone number', async () => {
    const { client } = fixtures();
    expect(await resolvePhone(client as any, '12345@lid')).toBe('919000000000');
  });
  it('preserves the linked session on shutdown', async () => {
    const client = { logout: vi.fn(), destroy: vi.fn().mockResolvedValue(undefined) };
    (manager as any).client = client;
    await manager.disconnect(false);
    expect(client.logout).not.toHaveBeenCalled(); expect(client.destroy).toHaveBeenCalled();
  });
});
