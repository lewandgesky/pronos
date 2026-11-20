import { DatabaseSync } from 'node:sqlite';
import type { RelayEvent } from '../../supabase/functions/_shared/payment-webhook.ts';

/**
 * Durable local state of the relay (SQLite file on the VPS, built into Node: no dependency):
 * - payments: provider reference -> our order id and amount, recorded when the relay creates the
 *   payment, so a provider webhook is never trusted to tell which order it is about;
 * - outbox: signed-ready events to forward to Supabase, with retries (§9). One row per eventId.
 * No phone number is ever stored here (INV-03).
 */
export interface OutboxItem {
  id: number;
  eventId: string;
  body: string;
  attempts: number;
  createdAt: number;
  alerted: boolean;
}

export class RelayStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      create table if not exists payments (
        provider_ref text primary key,
        order_id     text not null,
        amount_xaf   integer not null,
        created_at   integer not null
      );
      create table if not exists outbox (
        id           integer primary key autoincrement,
        event_id     text not null unique,
        body         text not null,
        attempts     integer not null default 0,
        next_at      integer not null,
        created_at   integer not null,
        delivered_at integer,
        last_status  integer,
        alerted      integer not null default 0
      );
      create index if not exists outbox_due on outbox (delivered_at, next_at);
    `);
  }

  rememberPayment(providerRef: string, orderId: string, amountXaf: number, now: number): void {
    this.#db
      .prepare(
        'insert into payments (provider_ref, order_id, amount_xaf, created_at) values (?, ?, ?, ?) on conflict (provider_ref) do nothing',
      )
      .run(providerRef, orderId, amountXaf, now);
  }

  orderFor(providerRef: string): { orderId: string; amountXaf: number } | null {
    const row = this.#db
      .prepare('select order_id, amount_xaf from payments where provider_ref = ?')
      .get(providerRef) as { order_id: string; amount_xaf: number } | undefined;
    return row ? { orderId: row.order_id, amountXaf: row.amount_xaf } : null;
  }

  /** Queues an event once (dedupe on eventId). Returns false when it was already queued. */
  enqueue(event: RelayEvent, now: number): boolean {
    const result = this.#db
      .prepare(
        'insert into outbox (event_id, body, next_at, created_at) values (?, ?, ?, ?) on conflict (event_id) do nothing',
      )
      .run(event.eventId, JSON.stringify(event), now, now);
    return result.changes > 0;
  }

  due(now: number): OutboxItem[] {
    const rows = this.#db
      .prepare(
        'select id, event_id, body, attempts, created_at, alerted from outbox where delivered_at is null and next_at <= ? order by id',
      )
      .all(now) as {
      id: number;
      event_id: string;
      body: string;
      attempts: number;
      created_at: number;
      alerted: number;
    }[];
    return rows.map((r) => ({
      id: r.id,
      eventId: r.event_id,
      body: r.body,
      attempts: r.attempts,
      createdAt: r.created_at,
      alerted: r.alerted === 1,
    }));
  }

  markDelivered(id: number, now: number, status: number): void {
    this.#db
      .prepare(
        'update outbox set delivered_at = ?, last_status = ?, attempts = attempts + 1 where id = ?',
      )
      .run(now, status, id);
  }

  markFailed(id: number, nextAt: number, status: number | null): void {
    this.#db
      .prepare(
        'update outbox set attempts = attempts + 1, next_at = ?, last_status = ? where id = ?',
      )
      .run(nextAt, status, id);
  }

  markAlerted(id: number): void {
    this.#db.prepare('update outbox set alerted = 1 where id = ?').run(id);
  }
}
