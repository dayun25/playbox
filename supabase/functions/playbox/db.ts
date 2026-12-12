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
  creates: number;
  source_creates: number;
  source_joins: number;
  room_writes: number;
  max_players: number;
  max_events: number;
}
export class Rejected extends Error {}
export function check(value: unknown, message = '请求格式有误'): asserts value {
  if (!value) throw new Rejected(message);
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
export async function snapshot(
  q: Query,
  action: 'sync' | 'read',
  code: string,
  ticket: string,
  metadataOnly = false,
) {
  const req = { action, code, ticket, ...(metadataOnly ? { skipEvents: true } : {}) };
  const [{ body }] = await q<{ body: Row }>(
    'select playbox_private.snapshot($1::text::jsonb) as body',
    JSON.stringify(req),
  );
  check(body && !body.error, '房间状态已变化，请重试');
  return body;
}
