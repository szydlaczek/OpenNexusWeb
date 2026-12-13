import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { AvButton } from 'avero-ui/button';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [App], providers: [provideRouter(routes)] });
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
  });

  it('routes unknown paths back to the home screen', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/unknown');
    await fixture.whenStable();

    expect(router.url).toBe('/');
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Witaj w OpenNexus');
  });

  it('opens the customers preview and returns home through the navigation', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    const [home, customers] = fixture.nativeElement.querySelectorAll('nav a');

    customers.click();
    await fixture.whenStable();
    expect(router.url).toBe('/customers');
    expect(fixture.nativeElement.querySelector('av-message').textContent).toContain('po podłączeniu API');

    home.click();
    await fixture.whenStable();
    expect(router.url).toBe('/');
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Witaj w OpenNexus');
  });

  it('switches the document theme with the Avero button', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.debugElement.query(By.directive(AvButton)).nativeElement;

    button.click();
    await fixture.whenStable();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.click();
    await fixture.whenStable();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });
});
