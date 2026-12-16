import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { Session } from './session';

interface Detail {
  standalone: boolean;
  name: string;
  email: string | null;
  phone: string | null;
}

@Component({
  selector: 'app-record-detail',
  styleUrl: './customers.scss',
  template: `
    <section aria-live="polite">
      @if (detail(); as record) {
        <h2>{{ kind() === 'Contact' ? 'Kontakt' : 'Klient' }} — {{ record.name }}</h2>
        <p>E-mail: {{ record.email || '—' }}</p>
        <p>Telefon: {{ record.phone || '—' }}</p>
      } @else if (error()) {
        <p role="alert">{{ error() }}</p>
      } @else {
        <p role="status">Wczytywanie…</p>
      }
    </section>
  `,
})
export class RecordDetail {
  readonly kind = input.required<'Customer' | 'Contact'>();
  readonly id = input.required<string>();
  readonly customerId = input<string>();
  readonly denied = output<void>();
  protected readonly detail = signal<Detail | null>(null);
  readonly standaloneContact = computed(() => this.detail()?.standalone === true);
  readonly ready = computed(() => this.detail() !== null);
  private readonly refresh = signal(0);

  reload() {
    this.refresh.update(value => value + 1);
  }

  protected readonly error = signal('');
  private readonly session = inject(Session);

  constructor() {
    const revision = this.session.identityRevision();
    effect(onCleanup => {
      this.refresh();
      this.detail.set(null);
      this.error.set('');
      if (this.session.identityRevision() !== revision || this.session.state() !== 'authenticated') return;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      void this.load(this.kind(), this.id(), this.customerId(), controller.signal);
    });
  }

  private async load(kind: 'Customer' | 'Contact', id: string, customerId: string | undefined, signal: AbortSignal) {
    try {
      const response = await (kind === 'Contact' ? this.session.contact(id, signal) : this.session.customer(id, signal));
      if (!response || signal.aborted) return;
      if (response.status === 403) {
        this.error.set('Brak uprawnień do odczytu danych.');
        this.denied.emit();
        return;
      }
      if (response.status === 404) return this.error.set('Nie znaleziono rekordu.');
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (signal.aborted) return;
      if (data.id !== id || (customerId !== undefined && data.customerId !== customerId)) {
        return this.error.set('Nie znaleziono rekordu.');
      }
      const names = kind === 'Contact' ? [data.firstName, data.lastName] : [data.name];
      if (names.some(value => typeof value !== 'string' || !value.trim()) ||
          [data.email, data.phone].some(value => value != null && typeof value !== 'string')) throw new Error();
      this.detail.set({
        standalone: kind === 'Contact' && data.customerId === null,
        name: names.join(' '), email: data.email, phone: data.phone,
      });
    } catch {
      if (!signal.aborted) this.error.set('Nie udało się pobrać danych. Spróbuj ponownie.');
    }
  }
}
