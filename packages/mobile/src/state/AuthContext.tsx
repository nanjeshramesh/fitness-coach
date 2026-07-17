import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import * as Keychain from 'react-native-keychain';
import {
  AuthTokens,
  confirmSignUp as cognitoConfirmSignUp,
  signIn as cognitoSignIn,
  signUp as cognitoSignUp,
  refreshSession,
  signOutLocal,
} from '../api/auth';
import { ApiClient } from '../api/client';
import { AuthState, authReducer, initialAuthState, isTokenExpiringSoon } from './authReducer';

const KEYCHAIN_SERVICE = 'fitness-coach-auth';

interface AuthContextValue {
  state: AuthState;
  apiClient: ApiClient;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  confirmSignUp(email: string, code: string): Promise<void>;
  signOut(): void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function persistTokens(email: string, tokens: AuthTokens): Promise<void> {
  await Keychain.setGenericPassword(email, JSON.stringify(tokens), { service: KEYCHAIN_SERVICE });
}

async function loadPersistedTokens(): Promise<{ email: string; tokens: AuthTokens } | null> {
  const result = await Keychain.getGenericPassword({ service: KEYCHAIN_SERVICE });
  if (!result) return null;
  return { email: result.username, tokens: JSON.parse(result.password) as AuthTokens };
}

async function clearPersistedTokens(): Promise<void> {
  await Keychain.resetGenericPassword({ service: KEYCHAIN_SERVICE });
}

export function AuthProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [state, dispatch] = useReducer(authReducer, initialAuthState);
  // getAccessToken (below) is memoized once and must read live state, since
  // ApiClient holds onto that closure for its whole lifetime.
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    loadPersistedTokens().then((persisted) => {
      if (persisted) dispatch({ type: 'SIGN_IN_SUCCESS', email: persisted.email, tokens: persisted.tokens });
    });
  }, []);

  const getAccessToken = useMemo(() => {
    return async (): Promise<string | null> => {
      const current = stateRef.current;
      if (!current.tokens || !current.email) return null;

      if (!isTokenExpiringSoon(current.tokens, Date.now())) {
        return current.tokens.accessToken;
      }

      // One silent refresh attempt; any failure signs the user out rather
      // than retrying, so a stale/revoked refresh token doesn't loop.
      dispatch({ type: 'REFRESH_START' });
      try {
        const refreshed = await refreshSession(current.email, current.tokens.refreshToken);
        await persistTokens(current.email, refreshed);
        dispatch({ type: 'REFRESH_SUCCESS', tokens: refreshed });
        return refreshed.accessToken;
      } catch {
        dispatch({ type: 'REFRESH_FAILURE' });
        await clearPersistedTokens();
        return null;
      }
    };
  }, []);

  const apiClient = useMemo(() => new ApiClient(getAccessToken), [getAccessToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      apiClient,
      async signIn(email: string, password: string) {
        const tokens = await cognitoSignIn(email, password);
        await persistTokens(email, tokens);
        dispatch({ type: 'SIGN_IN_SUCCESS', email, tokens });
      },
      signUp: cognitoSignUp,
      confirmSignUp: cognitoConfirmSignUp,
      signOut() {
        if (state.email) signOutLocal(state.email);
        void clearPersistedTokens();
        dispatch({ type: 'SIGN_OUT' });
      },
    }),
    [state, apiClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
