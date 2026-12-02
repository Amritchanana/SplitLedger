vi.mock('groq-sdk', () => ({
  __esModule: true,
  default: vi.fn()
}));

import Groq from 'groq-sdk';

describe('NLP parser authentication', () => {
  const originalKey = process.env.GROQ_API_KEY;
  const create = vi.fn();
  let parseMessageWithLLM: typeof import('../src/services/nlpParser').parseMessageWithLLM;

  beforeEach(async () => {
    delete process.env.GROQ_API_KEY;
    vi.clearAllMocks();
    create.mockReset();
    (Groq as unknown as import('vitest').Mock).mockImplementation(function () {
      return { chat: { completions: { create } } };
    });
    // Reproduce startup: services are imported before dotenv loads the key.
    vi.resetModules();
    parseMessageWithLLM = (await import('../src/services/nlpParser')).parseMessageWithLLM;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalKey;
    vi.restoreAllMocks();
  });

  it('uses the key loaded after the module was imported', async () => {
    process.env.GROQ_API_KEY = 'test-key-loaded-from-env';
    create.mockResolvedValue({ choices: [{ message: { content: '{"intent":"HELP","confidence":1}' } }] });

    expect(await parseMessageWithLLM('help', 'Amrit', [])).toEqual({ intent: 'HELP', confidence: 1 });
    expect(Groq).toHaveBeenLastCalledWith({ apiKey: 'test-key-loaded-from-env', timeout: 20000, maxRetries: 0 });
  });

  it('does not construct a client or send requests when the key is missing', async () => {
    const result = await parseMessageWithLLM('help', 'Amrit', []);
    expect(result.missingInformation).toBe('GROQ_API_KEY is not configured.');
    expect(Groq).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not try another model after an authentication failure', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    create.mockRejectedValue(Object.assign(new Error('Invalid API Key'), { status: 401 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect((await parseMessageWithLLM('help', 'Amrit', [])).intent).toBe('UNKNOWN');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('still tries the next model for a model failure', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    create.mockRejectedValueOnce(Object.assign(new Error('Model unavailable'), { status: 503 }));
    create.mockResolvedValueOnce({ choices: [{ message: { content: '{"intent":"HELP","confidence":1}' } }] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect((await parseMessageWithLLM('help', 'Amrit', [])).intent).toBe('HELP');
    expect(create).toHaveBeenCalledTimes(2);
  });
});
