import {
  check,
  object,
  Rejected,
  uuid,
  type Query,
  type Transaction,
  type Row,
  type Limits,
} from './db.ts';
import { score } from './score.ts';
import { undercover } from './undercover.ts';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'apikey, authorization, content-type, x-client-info',
  'cache-control': 'no-store',
};
const actions = {
  score: ['ping', 'create', 'join', 'push', 'meta', 'profile', 'leave'],
  party: ['create', 'join', 'start', 'vote', 'reset', 'kick', 'leave', 'close'],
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
  check(body.service === 'score' || body.service === 'party', '服务类型无效');
  check(
    typeof body.req.action === 'string' && actions[body.service].includes(body.req.action),
    '未知操作',
  );
  check(body.service === 'score' || length <= 2048, '卧底请求超过 2 KB');
  return { service: body.service as keyof typeof actions, op: body.req.action, req: body.req };
}
async function withinLimits(
  q: Query,
  svc: string,
  op: string,
  req: Row,
  headers: Headers,
  cfg: Limits & { source_header: string | null },
) {
  const source =
    (cfg.source_header && headers.get(cfg.source_header)) ||
    (typeof req.device === 'string' && req.device.slice(0, 128)) ||
    'anonymous';
  const isEntry = op === 'create' || op === 'join';
  const cost = op === 'push' && Array.isArray(req.events) ? Math.max(1, req.events.length) : 1;
  const [{ allowed }] = await q<{ allowed: boolean }>(
    `
   select playbox_private.allow_request(
     left(md5(salt::text||$1::text),$2::int)||$3::text,$4::int,$5::int) allowed
   from playbox_private.service_config`,
    source,
    isEntry ? 4 : 3,
    isEntry ? op : ':write',
    op === 'create' ? cfg.source_creates : op === 'join' ? cfg.source_joins : 180,
    cost,
  );
  if (!allowed) return false;
  if (isEntry) {
    return (
      await q<{ ok: boolean }>(
        'select playbox_private.allow_request($1,$2) ok',
        'global:' + op,
        op === 'create' ? cfg.creates : 600,
      )
    )[0].ok;
  }
  if (svc === 'score' && ['profile', 'push', 'meta'].includes(op)) {
    if (!uuid(req.ticket) || typeof req.code !== 'string') return false;
    const [row] = await q<{ ok: boolean }>(
      "select playbox_private.allow_request('score:'||code,$3,$4) ok from playbox_private.room_access where ticket=$1 and code=$2",
      req.ticket,
      req.code,
      cfg.room_writes,
      cost,
    );
    check(row, '请重新加入房间');
    return row.ok;
  }
  return true;
}

export function createHandler(transaction: Transaction, keys: string[]) {
  return async (request: Request) => {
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
    try {
      const result = await transaction(async (q) => {
        await q("set local lock_timeout='2s'");
        await q("set local statement_timeout='4s'");
        const [cfg] = await q<
          Limits & { source_header: string | null }
        >(`select enabled,maintenance,locked,next_run<=now() as due,
         max_rooms,creates,source_creates,source_joins,room_writes,max_players,max_events,source_header
         from playbox_private.service_config`);
        if (!cfg?.enabled) return { error: '服务维护中' };
        if (op === 'ping') return { ok: true };
        let result: Row,
          outcome = 'ok';
        // A rejected mutation rolls back independently. Its quota and aggregate count still commit.
        try {
          if (!(await withinLimits(q, service, op, req, request.headers, cfg))) {
            outcome = 'limited';
            result = { error: '操作频繁，请稍后重试', limited: true };
          } else {
            if (op === 'create' && cfg.maintenance && cfg.due) await q('select playbox_private.prune()');
            await q('savepoint mutation');
            try {
              result = service === 'score' ? await score(q, req, cfg) : await undercover(q, req, cfg);
            } catch (e) {
              await q('rollback to savepoint mutation');
              if (e instanceof Rejected) throw e;
              const code = String((e as { code?: string }).code || '');
              if (/^2[23]/.test(code)) throw new Rejected('请求格式异常或数据冲突');
              throw e;
            }
          }
        } catch (e) {
          if (!(e instanceof Rejected)) throw e;
          outcome = 'rejected';
          result = { error: e.message };
        }
        await q(
          `insert into playbox_private.service_stats as s(day,service,operation,outcome)
          values(current_date,$1,$2,$3) on conflict(day,service,operation,outcome) do update set calls=s.calls+1`,
          service,
          op,
          outcome,
        );
        return result;
      });
      return json(result, result.limited ? 429 : result.error ? 400 : 200);
    } catch (e) {
      const code = String((e as { code?: string })?.code || '');
      console.error(
        JSON.stringify({ service, op, code: /^[0-9A-Z]{5}$/.test(code) ? code : 'internal' }),
      );
      return json({ error: '联机服务暂时不可用，请稍后重试' }, 503);
    }
  };
}
