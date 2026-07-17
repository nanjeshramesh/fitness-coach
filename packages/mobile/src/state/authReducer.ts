import { AuthTokens } from '../api/auth';

export type AuthStatus = 'signedOut' | 'signedIn' | 'refreshing';

export interface AuthState {
  status: AuthStatus;
  email: string | null;
  tokens: AuthTokens | null;
}

export type AuthAction =
  | { type: 'SIGN_IN_SUCCESS'; email: string; tokens: AuthTokens }
  | { type: 'REFRESH_START' }
  | { type: 'REFRESH_SUCCESS'; tokens: AuthTokens }
  | { type: 'REFRESH_FAILURE' }
  | { type: 'SIGN_OUT' };

export const initialAuthState: AuthState = { status: 'signedOut', email: null, tokens: null };

export function authReducer(state: AuthState, action: AuthAction): AuthState {
  switch (action.type) {
    case 'SIGN_IN_SUCCESS':
      return { status: 'signedIn', email: action.email, tokens: action.tokens };
    case 'REFRESH_START':
      return state.status === 'signedIn' ? { ...state, status: 'refreshing' } : state;
    case 'REFRESH_SUCCESS':
      return { ...state, status: 'signedIn', tokens: action.tokens };
    case 'REFRESH_FAILURE':
      return initialAuthState;
    case 'SIGN_OUT':
      return initialAuthState;
  }
}

const REFRESH_BUFFER_MS = 60_000;

/** True once the access token is within a minute of expiring (or already expired). */
export function isTokenExpiringSoon(tokens: AuthTokens | null, now: number): boolean {
  if (!tokens) return false;
  return tokens.expiresAt - now <= REFRESH_BUFFER_MS;
}
