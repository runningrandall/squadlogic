import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: {
      accessToken: {
        toString: () => 'access-token-123',
        payload: { 'custom:organizationId': 'org-1', email: 'admin@example.com' },
      },
      idToken: {
        payload: { 'custom:organizationId': 'org-1', email: 'admin@example.com' },
      },
    },
  })),
}));

import { api } from '../api';

describe('api client headers', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
  });

  it('omits Content-Type header on DELETE requests without a body', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 204,
      json: async () => undefined,
    });

    await api.delete('/team-members/tm-1');

    expect(mockFetch).toHaveBeenCalledWith(
      '/team-members/tm-1',
      expect.objectContaining({
        method: 'DELETE',
        body: undefined,
      }),
    );
    const headers = mockFetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers['Authorization']).toBe('Bearer access-token-123');
  });

  it('sets Content-Type: application/json when a JSON body is provided on DELETE', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ deleted: true }),
    });

    const result = await api.delete<{ deleted: boolean }>('/me/account', {
      confirmation: 'DELETE',
    });

    expect(result).toEqual({ deleted: true });
    expect(mockFetch).toHaveBeenCalledWith(
      '/me/account',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ confirmation: 'DELETE' }),
      }),
    );
    const headers = mockFetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('sets Content-Type: application/json when a JSON body is provided', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ id: 'inv-1' }),
    });

    await api.post('/invitations', { orgRole: 'OrgManager' });

    const headers = mockFetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(mockFetch.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ orgRole: 'OrgManager' }),
    );
  });
});
