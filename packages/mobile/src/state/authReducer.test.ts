import { AuthState, authReducer, initialAuthState, isTokenExpiringSoon } from './authReducer';
import { AuthTokens } from '../api/auth';

const tokens: AuthTokens = { accessToken: 'a', idToken: 'i', refreshToken: 'r', expiresAt: 1_000_000 };

describe('authReducer', () => {
  it('starts signed out', () => {
    expect(initialAuthState).toEqual({ status: 'signedOut', email: null, tokens: null });
  });

  it('transitions to signedIn on SIGN_IN_SUCCESS', () => {
    const state = authReducer(initialAuthState, { type: 'SIGN_IN_SUCCESS', email: 'a@b.com', tokens });
    expect(state).toEqual({ status: 'signedIn', email: 'a@b.com', tokens });
  });

  it('moves to refreshing on REFRESH_START only when signed in', () => {
    const signedIn: AuthState = { status: 'signedIn', email: 'a@b.com', tokens };
    expect(authReducer(signedIn, { type: 'REFRESH_START' }).status).toBe('refreshing');
    expect(authReducer(initialAuthState, { type: 'REFRESH_START' })).toEqual(initialAuthState);
  });

  it('returns to signedIn with new tokens on REFRESH_SUCCESS', () => {
    const refreshing: AuthState = { status: 'refreshing', email: 'a@b.com', tokens };
    const newTokens: AuthTokens = { ...tokens, accessToken: 'new-access' };
    const state = authReducer(refreshing, { type: 'REFRESH_SUCCESS', tokens: newTokens });
    expect(state).toEqual({ status: 'signedIn', email: 'a@b.com', tokens: newTokens });
  });

  it('signs out entirely on REFRESH_FAILURE', () => {
    const refreshing: AuthState = { status: 'refreshing', email: 'a@b.com', tokens };
    expect(authReducer(refreshing, { type: 'REFRESH_FAILURE' })).toEqual(initialAuthState);
  });

  it('signs out on SIGN_OUT', () => {
    const signedIn: AuthState = { status: 'signedIn', email: 'a@b.com', tokens };
    expect(authReducer(signedIn, { type: 'SIGN_OUT' })).toEqual(initialAuthState);
  });
});

describe('isTokenExpiringSoon', () => {
  it('is false when there are no tokens', () => {
    expect(isTokenExpiringSoon(null, 0)).toBe(false);
  });

  it('is false when well before expiry', () => {
    expect(isTokenExpiringSoon(tokens, tokens.expiresAt - 5 * 60_000)).toBe(false);
  });

  it('is true within the 60s buffer before expiry', () => {
    expect(isTokenExpiringSoon(tokens, tokens.expiresAt - 30_000)).toBe(true);
  });

  it('is true once already expired', () => {
    expect(isTokenExpiringSoon(tokens, tokens.expiresAt + 1)).toBe(true);
  });
});
