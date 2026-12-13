import { inject, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { App } from './app/app';
import { routes } from './app/app.routes';
import { Session } from './app/session';

bootstrapApplication(App, {
  providers: [
    provideRouter(routes),
    provideAppInitializer(() => inject(Session).initialize()),
  ],
}).catch(error => console.error(error));
