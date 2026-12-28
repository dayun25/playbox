import { measure } from './timing.ts';
import {
  check,
  object,
  Rejected,
  uuid,
  recordOutcome,
  type Query,
  type Transaction,
  type Row,
  type Limits,
} from './db.ts';
import { score } from './score.ts';
import { undercover } from './undercover.ts';
import { submitFeedback } from './feedback.ts';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'apikey, authorization, content-type, x-client-info',
  'access-control-max-age': '1800',
  'cache-control': 'no-store',
};
const actions = {
  feedback: ['submit'],
  score: ['ping', 'create', 'join', 'push', 'meta', 'profile', 'leave', 'archive', 'reopen'],
  party: ['create', 'join', 'profile', 'start', 'vote', 'reset', 'kick', 'retire', 'leave', 'close'],
};
const json = (result: Row, status = 200) => Response.json(result, { headers: cors, status });
async function decode(request: Request) {
  const reader = request.body?.getReader();
  check(reader, '请求为空');
  const chunks = new Uint8Array(65536);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > chunks.length) {
      await reader.cancel();
      throw new Rejected('请求超过 64 KB');
    }
    chunks.set(value, length);
    length += value.length;
  }
  const body: unknown = JSON.parse(new TextDecoder().decode(chunks.subarray(0, length)));
  check(object(body) && object(body.req), '请求格式不正确');
  check(body.service === 'score' || body.service === 'party' || body.service === 'feedback', '服务类型无效');
  check(
    typeof body.req.action === 'string' && actions[body.service].includes(body.req.action),
    '未知操作',
  );
  if (body.service === 'feedback') check(length <= 8192, '反馈内容过长');
  if (body.service === 'party') {
    const avatar = body.req.avatar;
    const extra = (body.req.action === 'create' || body.req.action === 'join') &&
      typeof avatar === 'string' ? Math.min(24000, avatar.length) : 0;
    check(length <= 2048 + extra, '卧底请求过大');
  }
  return { service: body.service as keyof typeof actions, op: body.req.action, req: body.req };
}

// One statement reads configuration, consumes the budgets in order and locks the room.
// Reading seats must happen in the NEXT statement, after a competing voter has committed.
async function admit(
  q: Query,
  service: string,
  op: string,
  req: Row,
  headers: Headers,
  sourceHeader: string | null = null,
): Promise<Limits & { allowed: boolean | null }> {
  const source =
    (sourceHeader && headers.get(sourceHeader)) ||
    (typeof req.device === 'string' && req.device.slice(0, 128)) ||
    'anonymous';
  const cost = op === 'push' && Array.isArray(req.events) ? Math.max(1, req.events.length) : 1;
  const code = typeof req.code === 'string' ? req.code.slice(0, 13) : '';
  const [cfg] = await q<Limits & { source_header: string | null; allowed: boolean | null }>(
    `
 with config as materialized (
   select set_config('lock_timeout','2s',true),set_config('statement_timeout','4s',true),
     enabled,maintenance,locked,next_run<=now() as due,max_rooms,max_players,max_events,
     creates,room_writes,source_header,source_creates,source_joins,
     left(md5(salt::text||$1::text),case when $2 in ('create','join') then 4 else 3 end) as bucket
   from playbox_private.service_config
 ), gate as materialized (
   select *,case
    when not enabled or source_header is distinct from $3::text then false
    when $2 in ('create','join') then
      case when playbox_private.allow_request(bucket||$2,case when $2='create' then source_creates else source_joins end)
        then playbox_private.allow_request('global:'||$2,case when $2='create' then creates else 600 end)
        else false end
    when not playbox_private.allow_request(bucket||':write',180,$4) then false
    when $5='score' and $2 in ('push','meta','profile','archive','reopen') then
      (select playbox_private.allow_request('score:'||a.code,room_writes,$4)
       from playbox_private.room_access a where a.ticket=$6 and a.code=$7)
    else true end as allowed
   from config
 )
 select enabled,maintenance,locked,due,max_rooms,max_players,max_events,allowed,source_header,
   case when allowed and $2<>'create' then
     case when $5='party' then
       (select jsonb_build_object('phase',phase,'turn',turn,'spies',array_prepend(spy,extra_spies))
         from playbox_private.rooms where code=$7 and expires>now() for update)
     else
       (select jsonb_build_object('players',players) from public.rooms where room_code=$7 for update)
     end
   end as room
 from gate`,
    source,
    op,
    sourceHeader,
    cost,
    service,
    uuid(req.ticket) ? req.ticket : null,
    code,
  );
  check(cfg, '服务未配置');
  // Resolve a custom trusted header only when explicitly configured. Never send all headers to SQL.
  if (cfg.source_header !== sourceHeader) {
    check(sourceHeader === null, '服务配置变更，请重试');
    const [resolved] = await Promise.all([
      admit(q, service, op, req, headers, cfg.source_header),
      q('savepoint mutation'),
    ]);
    return resolved;
  }
  return cfg;
}

export function createHandler(transaction: Transaction, keys: string[], sampleRate = 0.1, githubToken = '') {
  let first = true;
  return async (request: Request) => {
    const start = performance.now();
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ error: '仅支持 POST' }, 405);
    const key = request.headers.get('apikey');
    if (!key || !keys.includes(key)) return json({ error: '请检查项目公开密钥' }, 401);
    let input;
    try {
      input = await decode(request);
    } catch (e) {
      return json({ error: e instanceof Rejected ? e.message : '请求格式无效' }, 400);
    }
    const { service, op, req } = input;
    if (service === 'feedback') {
      try {
        const result = await submitFeedback(transaction, req, request.headers, githubToken);
        return json(result.body, result.status);
      } catch {
        return json({ error: '反馈服务暂时不可用，请稍后重试' }, 503);
      }
    }
    const timing = measure(start, service, op, first, sampleRate);
    first = false;
    try {
      const result = await transaction(async (raw) => {
        const q = timing.entered(raw);
        try {
          if (op === 'ping') {
            const [cfg] = await q('select enabled from playbox_private.service_config');
            return cfg?.enabled ? { ok: true } : { error: '服务维护中' };
          }
          // postgres.js sends the commands in call order on the reserved transaction connection.
          // Quota stays outside the savepoint. Failed mutations roll back their success counters.
          const [cfg] = await Promise.all([
            admit(q, service, op, req, request.headers),
            q('savepoint mutation'),
          ]);
          if (!cfg.enabled) return { error: '服务维护中' };
          if (cfg.allowed === false) {
            await recordOutcome(q, service, op, 'limited');
            return { error: '操作频繁，请稍后重试', limited: true };
          }
          try {
            check(cfg.allowed, '请重新加入房间');
            if (op === 'create' && cfg.maintenance && cfg.due) await q('select playbox_private.prune()');
            return await (service === 'score' ? score(q, req, cfg) : undercover(q, req, cfg));
          } catch (e) {
            const code = String((e as { code?: string })?.code || '');
            if (!(e instanceof Rejected) && !/^2[23]/.test(code)) throw e;
            await q('rollback to savepoint mutation');
            await recordOutcome(q, service, op, 'rejected');
            return { error: e instanceof Rejected ? e.message : '请求格式异常或数据冲突' };
          }
        } finally {
          timing.finishing();
        }
      });
      return timing.response(result, result.limited ? 429 : result.error ? 400 : 200, cors);
    } catch (e) {
      const code = String((e as { code?: string })?.code || '');
      return timing.response(
        { error: '联机服务暂时不可用，请稍后重试' },
        503,
        cors,
        /^[0-9A-Z]{5}$/.test(code) ? code : 'internal',
      );
    }
  };
}
