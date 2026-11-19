/**
 * §10: structured JSON logs with a correlation id. Never a phone number, JWT or secret (INV-03).
 * Fields whose name looks sensitive are redacted, and E.164-looking strings are masked.
 */
const SENSITIVE_KEY = /phone|msisdn|token|secret|authorization|signature|jwt|password|key/i;
const E164 = /\+?\d{8,15}/g;

type Level = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;

export function redact(value: unknown, key = ''): unknown {
  if (key && SENSITIVE_KEY.test(key)) return '[redacted]';
  if (typeof value === 'string') return value.replace(E164, '[redacted]');
  if (Array.isArray(value)) return value.map((item: unknown) => redact(item));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]));
  }
  return value;
}

export interface Logger {
  log(level: Level, msg: string, fields?: LogFields): void;
}

function writeStdout(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function createLogger(write: (line: string) => void = writeStdout): Logger {
  return {
    log(level, msg, fields = {}) {
      const safe = redact(fields) as LogFields;
      write(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...safe }));
    },
  };
}
