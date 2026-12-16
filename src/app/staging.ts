import Keycloak from 'keycloak-js';

export const origin = location.origin;
export async function createIdentity() {
  const config = await stagingConfig();
  return config ? new Keycloak(config) : null;
}

// Deployment supplies public identifiers only. No configurable endpoints.
export async function stagingConfig() {
  if (location.protocol !== 'https:') return null;
  try {
    const response = await fetch('/staging.json', {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return null;
    const data = await response.json();
    const identifier = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
    if (data?.enabled !== true || Object.keys(data).length !== 3 ||
        !identifier(data.realm) || !identifier(data.clientId)) return null;
    return { url: location.origin + '/auth', realm: data.realm, clientId: data.clientId };
  } catch {
    return null;
  }
}
