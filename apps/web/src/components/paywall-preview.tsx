'use client';

import { useEffect, useState } from 'react';

/**
 * Blurred preview of a locked VIP section. INV-02: the content is FAKE and generated in the
 * browser after hydration, so the server HTML contains no tip at all, real or fake. Never pass
 * real tips to this component.
 */
interface FakeRow {
  id: number;
  meta: string;
  match: string;
  pick: string;
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function word(min: number, max: number): string {
  const length = min + Math.floor(Math.random() * (max - min + 1));
  let out = '';
  for (let i = 0; i < length; i += 1)
    out += LETTERS[Math.floor(Math.random() * LETTERS.length)] ?? 'x';
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function fakeRows(count: number): FakeRow[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    meta: `${word(5, 8)} · ${word(4, 9)} ${word(3, 6)}`,
    match: `${word(4, 9)} – ${word(4, 9)}`,
    pick: `${word(3, 6)} ${String(1 + Math.floor(Math.random() * 9))}.${String(Math.floor(Math.random() * 90) + 10)}`,
  }));
}

export function PaywallPreview() {
  const [rows, setRows] = useState<FakeRow[]>([]);
  useEffect(() => {
    setRows(fakeRows(3));
  }, []);

  return (
    <div className="paywall__preview" aria-hidden="true">
      {rows.map((row) => (
        <div className="panel tip" key={row.id}>
          <span className="tip__meta">{row.meta}</span>
          <span className="tip__match">{row.match}</span>
          <span>{row.pick}</span>
        </div>
      ))}
    </div>
  );
}
