import { isDevMode } from '@angular/core';
import Keycloak from 'keycloak-js';

// The production build replaces this entire module.
export const origin = 'http://127.0.0.1:4200';
export function createIdentity() {
  return isDevMode() && location.origin === origin
    ? new Keycloak({ url: 'https://localhost:8443', realm: 'web', clientId: 'web' })
    : null;
}
