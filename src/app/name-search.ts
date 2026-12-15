import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AvButton } from 'avero-ui/button';
import { Session } from './session';

interface Hit {
  kind: 'Customer' | 'Contact';
  id: string;
  label: string;
}

interface Results {
  items: Hit[];
  nextCursor: string | null;
}

interface Detail {
  name: string;
  email: string | null;
  phone: string | null;
  kind: Hit['kind'];
}

@Component({
  selector: 'app-name-search',
  imports: [AvButton, RouterLink],
  styleUrl: './customers.scss',
  template: `
    <h1>Klienci i kontakty</h1>
    <section>
      @if (session.state() === 'authenticated') {
        <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
        <form class="filters" role="search" (submit)="$event.preventDefault(); load()">
          <label>Nazwa klienta lub imię i nazwisko kontaktu
            <input #query type="search" autocomplete="off" spellcheck="false" aria-describedby="hint"
              [value]="term()" (input)="change(query.value)" />
          </label>
          <button avButton type="submit" [disabled]="!valid() || loading()">Szukaj</button>
        </form>
        <p id="hint">Wpisz od 2 do 100 znaków. Wielkość liter i polskie znaki mają znaczenie.
          Wpisz „Łódź” zamiast „łódź” lub „lodz”.</p>
        @if (loading()) { <p role="status">Wczytywanie…</p> }
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @if (page(); as results) {
          @if (results.items.length) {
            <ul aria-label="Wyniki wyszukiwania">
              @for (hit of results.items; track hit.kind + hit.id) {
                <li>
                  <div><span>{{ kinds[hit.kind] }}</span> <strong>{{ hit.label }}</strong></div>
                  <button avButton variant="secondary" (click)="load(null, hit)"
                    [attr.aria-label]="'Otwórz ' + kinds[hit.kind] + ' ' + hit.label">Otwórz</button>
                </li>
              }
            </ul>
            @if (results.nextCursor !== null) {
              <button avButton (click)="load(results.nextCursor)">Następna strona</button>
            }
          } @else {
            <p role="status">Brak wyników. Sprawdź pisownię lub wpisz krótszy fragment.</p>
          }
        }
        @if (detail(); as record) {
          <h2>{{ kinds[record.kind] }} — {{ record.name }}</h2>
          <p>E-mail: {{ record.email || '—' }}</p>
          <p>Telefon: {{ record.phone || '—' }}</p>
          <button avButton variant="secondary" (click)="load()">Wróć do wyników</button>
        }
      } @else {
        @if (session.state() === 'expired') { <p role="alert">Sesja wygasła.</p> }
        <a routerLink="/customers">Przejdź do logowania</a>
      }
    </section>
  `,
})
export class NameSearch {
  protected readonly session = inject(Session);
  protected readonly kinds = { Customer: 'Klient', Contact: 'Kontakt' };
  protected readonly term = signal('');
  protected readonly page = signal<Results | null>(null);
  protected readonly detail = signal<Detail | null>(null);
  protected readonly error = signal('');
  protected readonly loading = signal(false);
  private controller?: AbortController;

  constructor() {
    effect(() => {
      this.session.state();
      this.session.identityRevision();
      this.change('');
    });
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  protected valid() {
    const length = this.term().trim().length;
    return length >= 2 && length <= 100;
  }

  protected change(value: string) {
    this.controller?.abort();
    this.term.set(value);
    this.page.set(null);
    this.detail.set(null);
    this.error.set('');
    this.loading.set(false);
  }

  protected async load(cursor: string | null = null, hit?: Hit) {
    if (!this.valid() || this.loading()) return;
    this.change(this.term());
    this.loading.set(true);
    this.controller = new AbortController();
    const { signal } = this.controller;
    try {
      const response = await (hit
        ? hit.kind === 'Contact' ? this.session.contact(hit.id, signal) : this.session.customer(hit.id, signal)
        : this.session.searchNames(this.term().trim(), cursor, signal));
      if (!response || signal.aborted) return;
      if (response.status === 403) {
        this.change('');
        this.error.set('Brak uprawnień do odczytu danych.');
        return;
      }
      if (response.status === 400 && cursor) {
        this.error.set('Nie można pobrać kolejnej strony. Wyszukaj ponownie.');
        return;
      }
      if (response.status === 404 && hit) {
        this.error.set('Nie znaleziono rekordu. Wyszukaj ponownie.');
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (signal.aborted) return;
      if (hit) {
        if (data.id !== hit.id) throw new Error();
        const name = hit.kind === 'Contact' ? data.firstName + ' ' + data.lastName : data.name;
        this.detail.set({ kind: hit.kind, name, email: data.email, phone: data.phone });
      } else {
        const { items, nextCursor }: Results = data;
        if (!Array.isArray(items) || items.some(item =>
            !['Customer', 'Contact'].includes(item.kind) || typeof item.label !== 'string') ||
            !(nextCursor === null || typeof nextCursor === 'string' && nextCursor.length <= 1024)) throw new Error();
        this.page.set({ items, nextCursor });
      }
    } catch {
      if (!signal.aborted) this.error.set('Nie udało się pobrać danych. Spróbuj ponownie.');
    } finally {
      if (!signal.aborted) this.loading.set(false);
    }
  }
}
