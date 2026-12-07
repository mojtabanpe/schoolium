import { ConfigService } from '@nestjs/config';
import { IranPayamakService } from './iran-payamak.service';

describe('IranPayamakService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('sends the documented simple-message payload without exposing the key in the body', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: jest.fn().mockResolvedValue({ status: 'success', data: 42 }),
    });
    const config = {
      get: jest.fn(
        (key: string) =>
          ({
            FARAZ_SMS_API_KEY: 'secret-key',
            FARAZ_SMS_LINE_NUMBER: '500012345',
          })[key],
      ),
    } as unknown as ConfigService;

    const result = await new IranPayamakService(config).send(
      '09120000000',
      'سلام',
    );

    expect(result).toBe(42);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.iranpayamak.com/ws/v1/sms/simple',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Api-Key': 'secret-key' }),
        body: JSON.stringify({
          text: 'سلام',
          line_number: '500012345',
          recipients: ['09120000000'],
          number_format: 'english',
          schedule: null,
        }),
      }),
    );
    expect(
      JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body),
    ).not.toHaveProperty('api_key');
  });

  it('rejects a provider error response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: jest
        .fn()
        .mockResolvedValue({ status: 'error', messages: 'invalid line' }),
    });
    const config = {
      get: jest.fn(() => 'configured'),
    } as unknown as ConfigService;

    await expect(
      new IranPayamakService(config).send('09120000000', 'سلام'),
    ).rejects.toThrow('invalid line');
  });

  it('folds the Persian digits the provider panel hands out', async () => {
    // The line number is copied from a panel that renders it in Persian digits, and
    // the gateway would refuse it spelled that way.
    const config = { get: jest.fn((key: string) => ({ FARAZ_SMS_API_KEY: 'secret-key', FARAZ_SMS_LINE_NUMBER: '۲۰۰۰۲۱۷۸۵۸۴۴۷۵' })[key]) };
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ status: 'success', data: {} }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await new IranPayamakService(config as never).send('۰۹۱۲۰۰۰۰۰۰۰', 'سلام');

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.line_number).toBe('20002178584475');
    expect(body.recipients).toEqual(['09120000000']);
  });
});
