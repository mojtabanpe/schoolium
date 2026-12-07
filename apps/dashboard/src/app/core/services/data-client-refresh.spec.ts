import { DataClient, type AuthSession } from '@schoolium/data-client';

const expiredSession: AuthSession = {
  accessToken: 'expired-access',
  refreshToken: 'valid-refresh',
  user: {
    id: 'user-1',
    email: 'admin@example.com',
    username: 'admin',
    fullName: 'مدیر سامانه',
    role: 'admin',
    permissions: ['manage_users'],
  },
};

const refreshedSession: AuthSession = {
  ...expiredSession,
  accessToken: 'fresh-access',
  refreshToken: 'rotated-refresh',
};

describe('DataClient token refresh', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    localStorage.clear();
  });

  it('refreshes an expired access token and retries the original request once', async () => {
    const client = new DataClient('/api');
    client.setSession(expiredSession);
    const calls: Array<{ url: string; authorization: string | null }> = [];

    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, authorization: headers.get('Authorization') });
      if (url === '/api/auth/refresh') {
        return new Response(JSON.stringify(refreshedSession), { status: 200 });
      }
      if (headers.get('Authorization') === 'Bearer expired-access') {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const result = await client.request<{ ok: boolean }>('/protected');

    expect(result.data).toEqual({ ok: true });
    expect(client.getSession()).toEqual(refreshedSession);
    expect(calls).toEqual([
      { url: '/api/protected', authorization: 'Bearer expired-access' },
      { url: '/api/auth/refresh', authorization: null },
      { url: '/api/protected', authorization: 'Bearer fresh-access' },
    ]);
  });

  it('clears the session when the refresh token is rejected', async () => {
    const client = new DataClient('/api');
    client.setSession(expiredSession);

    globalThis.fetch = async () => new Response(
      JSON.stringify({ message: 'Unauthorized' }),
      { status: 401 },
    );

    const result = await client.request('/protected');

    expect(result.error?.message).toBe('Unauthorized');
    expect(client.getSession()).toBeNull();
  });
});
