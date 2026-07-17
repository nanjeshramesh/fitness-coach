import {
  AuthenticationDetails,
  CognitoRefreshToken,
  CognitoUser,
  CognitoUserAttribute,
  CognitoUserPool,
  CognitoUserSession,
} from 'amazon-cognito-identity-js';
import { ENV } from '../config/env';

export interface AuthTokens {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
}

const userPool = new CognitoUserPool({
  UserPoolId: ENV.COGNITO_USER_POOL_ID,
  ClientId: ENV.COGNITO_CLIENT_ID,
});

function sessionToTokens(session: CognitoUserSession): AuthTokens {
  return {
    accessToken: session.getAccessToken().getJwtToken(),
    idToken: session.getIdToken().getJwtToken(),
    refreshToken: session.getRefreshToken().getToken(),
    expiresAt: session.getAccessToken().getExpiration() * 1000,
  };
}

/**
 * Direct SRP auth against the Cognito pool provisioned by AppStack —
 * amazon-cognito-identity-js rather than full Amplify, since this is a
 * hand-authored CDK backend, not an Amplify-managed one.
 */
export function signUp(email: string, password: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const attributes = [new CognitoUserAttribute({ Name: 'email', Value: email })];
    userPool.signUp(email, password, attributes, [], (err) => (err ? reject(err) : resolve()));
  });
}

export function confirmSignUp(email: string, code: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const user = new CognitoUser({ Username: email, Pool: userPool });
    user.confirmRegistration(code, true, (err) => (err ? reject(err) : resolve()));
  });
}

export function signIn(email: string, password: string): Promise<AuthTokens> {
  return new Promise((resolve, reject) => {
    const user = new CognitoUser({ Username: email, Pool: userPool });
    const details = new AuthenticationDetails({ Username: email, Password: password });
    user.authenticateUser(details, {
      onSuccess: (session) => resolve(sessionToTokens(session)),
      onFailure: (err) => reject(err),
    });
  });
}

export function refreshSession(email: string, refreshTokenValue: string): Promise<AuthTokens> {
  return new Promise((resolve, reject) => {
    const user = new CognitoUser({ Username: email, Pool: userPool });
    user.refreshSession(new CognitoRefreshToken({ RefreshToken: refreshTokenValue }), (err, session) => {
      if (err || !session) return reject(err ?? new Error('No session returned from refresh'));
      resolve(sessionToTokens(session));
    });
  });
}

export function signOutLocal(email: string): void {
  const user = new CognitoUser({ Username: email, Pool: userPool });
  user.signOut();
}
