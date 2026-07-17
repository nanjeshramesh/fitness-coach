import { ApiClient, ApiError } from './client';

function mockFetchOnce(status: number, body: unknown, ok = status >= 200 && status < 300) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
}

beforeEach(() => {
  global.fetch = jest.fn();
});

describe('ApiClient', () => {
  it('attaches the bearer token when one is available', async () => {
    mockFetchOnce(200, { userId: 'u1' });
    const client = new ApiClient(async () => 'token-123', 'https://api.example.com');

    await client.getMe();

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers.authorization).toBe('Bearer token-123');
  });

  it('omits the authorization header when there is no token', async () => {
    mockFetchOnce(200, { userId: 'u1' });
    const client = new ApiClient(async () => null, 'https://api.example.com');

    await client.getMe();

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers.authorization).toBeUndefined();
  });

  it('sends a JSON-encoded body on POST/PUT', async () => {
    mockFetchOnce(200, { userId: 'u1', currentGoal: 'pickleball' });
    const client = new ApiClient(async () => 'token', 'https://api.example.com');

    await client.updateGoal({ goal: 'pickleball' });

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/me/goal');
    expect(init.method).toBe('PUT');
    expect(init.body).toBe(JSON.stringify({ goal: 'pickleball' }));
  });

  it('throws ApiError with the response status on failure', async () => {
    mockFetchOnce(401, 'Unauthorized');
    const client = new ApiClient(async () => 'expired-token', 'https://api.example.com');

    await expect(client.getMe()).rejects.toMatchObject({ status: 401 } as Partial<ApiError>);
  });

  it('returns undefined for a 204 response without parsing a body', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 204,
      json: async () => {
        throw new Error('should not be called');
      },
      text: async () => '',
    });
    const client = new ApiClient(async () => 'token', 'https://api.example.com');

    await expect(client.submitSuggestionFeedback({ activityId: 'a', category: 'c', rating: 'helpful' })).resolves.toBeUndefined();
  });
});
