import { describe, expect, it } from 'vitest';
import { AccessTokenError, signAccessToken, verifyAccessToken } from '../access-token.js';

const SECRET = 'a'.repeat(32);
const OTHER_SECRET = 'b'.repeat(32);

describe('signAccessToken / verifyAccessToken', () => {
  it('round-trips the payload', () => {
    const token = signAccessToken({ sub: 'user-1', sid: 'session-1' }, SECRET, 900);
    const payload = verifyAccessToken(token, SECRET);

    expect(payload).toEqual({ sub: 'user-1', sid: 'session-1' });
  });

  it('rejects a token signed with a different secret', () => {
    const token = signAccessToken({ sub: 'user-1', sid: 'session-1' }, SECRET, 900);

    expect(() => verifyAccessToken(token, OTHER_SECRET)).toThrow(AccessTokenError);
  });

  it('rejects an expired token', () => {
    const token = signAccessToken({ sub: 'user-1', sid: 'session-1' }, SECRET, -1);

    expect(() => verifyAccessToken(token, SECRET)).toThrow(AccessTokenError);
  });

  it('rejects a malformed token', () => {
    expect(() => verifyAccessToken('not-a-jwt', SECRET)).toThrow(AccessTokenError);
  });

  it('rejects a token with an unexpected algorithm (alg confusion)', () => {
    // 'none' algorithm token forged without a real signature.
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'user-1', sid: 'session-1' })).toString(
      'base64url',
    );
    const forged = `${header}.${payload}.`;

    expect(() => verifyAccessToken(forged, SECRET)).toThrow(AccessTokenError);
  });
});
