export type Row = Record<string, unknown>;
export type Query = <T = Row>(
  sql: string,
  ...params: (string | number | boolean | null)[]
) => Promise<T[]>;
export type Transaction = (work: (query: Query) => Promise<Row>) => Promise<Row>;
export interface Limits {
  enabled: boolean;
  locked: boolean;
  maintenance: boolean;
  due: boolean;
  max_rooms: number;
  max_players: number;
  max_events: number;
  room: Row | null;
}
export class Rejected extends Error {}
export function check(value: unknown, message = '请求格式有误'): asserts value {
  if (!value) throw new Rejected(message);
}
export function checkNickname(name: unknown): asserts name is string {
  check(typeof name === 'string' && name.trim() && Array.from(name).length <= 8, '请输入 1～8 字昵称');
}
export function object(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function id(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
export function uuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}
export function bytes(text: string) {
  return new TextEncoder().encode(text).byteLength;
}
export function recordOutcome(q: Query, service: string, op: string, outcome: string) {
  return q(
    `insert into playbox_private.service_stats as s(day,service,operation,outcome)
     values(current_date,$1,$2,$3) on conflict(day,service,operation,outcome) do update set calls=s.calls+1`,
    service,
    op,
    outcome,
  );
}

// Queue in order on ONE transaction connection. The snapshot has a fresh READ COMMITTED
// statement snapshot after the writes. A failed write or projection rolls back the entire batch.
export async function finish(
  q: Query,
  service: 'score' | 'party',
  op: string,
  code: string,
  ticket: string,
  writes: Promise<unknown>[] = [],
  cached?: { rosterTag: string; baseTurn: number; historyLength?: number },
) {
  const left = op === 'leave' || op === 'close';
  const req = {
    action: service === 'score' ? 'sync' : 'read',
    code,
    ticket,
    ...cached,
    ...(service === 'score' && op !== 'join' ? { skipEvents: true } : {}),
  };
  const view = left
    ? Promise.resolve([{ body: { left: true } as Row }])
    : q<{ body: Row }>('select playbox_private.snapshot($1::text::jsonb) as body', JSON.stringify(req));
  const [[{ body }]] = await Promise.all([
    view,
    ...writes,
    recordOutcome(q, service, op, 'ok'),
  ] as const);
  check(body && !body.error, '房间状态已变化，请重试');
  return body;
}
