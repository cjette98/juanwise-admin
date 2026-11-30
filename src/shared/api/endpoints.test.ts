import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import { contentApi } from './endpoints';
import { clearSession, setSession } from './session';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  setSession({
    idToken: 'id-token',
    refreshToken: 'refresh-token',
    expiresIn: '3600',
    user: { uid: 'teacher-1', role: 'admin' } as never,
  });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  clearSession();
});

describe('contentApi.deleteQuestion', () => {
  it('resolves on a 204 with no body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(contentApi.deleteQuestion('pk_1', 'history', 2, 8)).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/packs\/pk_1\/questions\/history\/2\/8$/);
    expect(init.method).toBe('DELETE');
  });

  it("rejects a 409 with the server's message", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'CONFLICT', message: 'Only the last question can be deleted — delete question 9 first.' },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const failure = contentApi.deleteQuestion('pk_1', 'history', 2, 8);
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({
      status: 409,
      message: 'Only the last question can be deleted — delete question 9 first.',
    });
  });
});
