import { describe, it, expect } from 'vitest';
import { buildApp } from '../app.js';

describe('buildApp JSON content-type parser', () => {
  it('accepts DELETE requests with Content-Type: application/json and empty body', async () => {
    const app = await buildApp();
    app.delete('/__test-empty-delete', async () => ({ ok: true }));

    const res = await app.inject({
      method: 'DELETE',
      url: '/__test-empty-delete',
      headers: {
        'content-type': 'application/json',
        'x-organization-id': 'org-1',
        'x-user-role': 'OrgAdmin',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    await app.close();
  });

  it('returns 400 ValidationError for malformed JSON payloads', async () => {
    const app = await buildApp();
    app.post('/__test-bad-json', async () => ({ ok: true }));

    const res = await app.inject({
      method: 'POST',
      url: '/__test-bad-json',
      headers: {
        'content-type': 'application/json',
        'x-organization-id': 'org-1',
        'x-user-role': 'OrgAdmin',
      },
      payload: '{bad json',
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: 'ValidationError',
      message: 'Invalid JSON payload',
      statusCode: 400,
    });
    await app.close();
  });
});
