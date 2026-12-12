import { bytes, check, id, object, snapshot, uuid, type Query, type Row, type Limits } from './db.ts';

type Player = Row & { id: string; name: string; active: boolean };
type Access = { ticket: string; is_host: boolean; player_id: string | null };
function validatePlayers(players: Player[], limit: number) {
  check(
    Array.isArray(players) &&
      players.length <= 120 &&
      players.every(
        (p) =>
          object(p) &&
          id(p.id) &&
          typeof p.active === 'boolean' &&
          typeof p.name === 'string' &&
          p.name.trim() &&
          p.name.length <= 32 &&
          (p.avatarUrl == null || (typeof p.avatarUrl === 'string' && p.avatarUrl.length <= 32768)) &&
          (p.color == null || (typeof p.color === 'string' && p.color.length <= 64)) &&
          (p.clientId == null || (typeof p.clientId === 'string' && p.clientId.length <= 128)),
      ),
    '玩家资料不合法',
  );
  const n = players.filter((p) => p.active).length;
  check(
    n >= 1 && n <= limit && new Set(players.map((p) => p.id)).size === players.length,
    '玩家重复或人数超限',
  );
  check(bytes(JSON.stringify(players)) <= 400000, '玩家资料过大');
}
function validateEvent(
  e: unknown,
  ids: Set<string>,
): asserts e is Row & { id: string; createdAt: number } {
  const valid = (v: unknown) => typeof v === 'string' && ids.has(v);
  check(
    object(e) &&
      id(e.id) &&
      typeof e.createdAt === 'number' &&
      Number.isSafeInteger(e.createdAt) &&
      e.createdAt >= 0 &&
      bytes(JSON.stringify(e)) <= 4096,
    '流水格式或大小不符合要求',
  );
  switch (e.type) {
    case 'reset':
      break;
    case 'delta':
      check(valid(e.playerId) && Number.isFinite(e.amount));
      break;
    case 'batch':
      check(
        object(e.deltas) && Object.entries(e.deltas).every(([k, v]) => valid(k) && Number.isFinite(v)),
      );
      break;
    case 'transfer': {
      const from = e.fromPlayerIds;
      check(
        valid(e.toPlayerId) &&
          Number.isFinite(e.amountPerFrom) &&
          Array.isArray(from) &&
          from.length > 0 &&
          from.length <= 12 &&
          new Set(from).size === from.length &&
          from.every((v) => valid(v) && v !== e.toPlayerId),
      );
      break;
    }
    case 'undo':
      check(id(e.targetEventId));
      break;
    default:
      check(false, '流水类型不支持');
  }
}

async function push(q: Query, code: string, events: unknown, players: Player[], cfg: Limits) {
  check(Array.isArray(events) && events.length > 0 && events.length <= 50, '每批限 1～50 条流水');
  const ids = new Set(players.map((p) => p.id)),
    incoming = new Set<string>(),
    undo = new Set<string>();
  for (const e of events) {
    validateEvent(e, ids);
    check(!incoming.has(e.id), '请勿重复提交同一条流水');
    if (e.type === 'undo' && !incoming.has(e.targetEventId as string))
      undo.add(e.targetEventId as string);
    incoming.add(e.id);
  }
  if (undo.size) {
    const [{ n }] = await q<{ n: number }>(
      'select count(*)::int n from public.score_events where room_code=$1 and id in (select jsonb_array_elements_text($2::text::jsonb))',
      code,
      JSON.stringify([...undo]),
    );
    check(n === undo.size, '未找到要撤销的流水');
  }
  // One round trip per batch. A retry may confirm identical rows, never overwrite another event.
  const [result] = await q<{ accepted: number; total: number }>(
    `
   with batch as (select value as payload,value->>'id' as id from jsonb_array_elements($2::text::jsonb)),
   added as (
     insert into public.score_events(room_code,id,payload,created_at)
       select $1,id,payload,(payload->>'createdAt')::bigint from batch
       on conflict(id) do nothing returning id
   )
   select ((select count(*) from added)+(select count(*) from batch b join public.score_events e
       on e.id=b.id and e.room_code=$1 and e.payload=b.payload))::int as accepted,
     ((select count(*) from added)+(select count(*) from public.score_events where room_code=$1))::int as total`,
    code,
    JSON.stringify(events),
  );
  check(result.accepted === events.length, '流水编号冲突');
  check(result.total <= cfg.max_events, '房间流水已达上限');
  return { ok: true };
}
async function editSettings(
  q: Query,
  code: string,
  meta: unknown,
  existing: Player[],
  cfg: Limits,
  creating: boolean,
) {
  check(
    object(meta) &&
      typeof meta.title === 'string' &&
      meta.title.trim() &&
      meta.title.length <= 100 &&
      typeof meta.initialScore === 'number' &&
      Number.isFinite(meta.initialScore) &&
      Array.isArray(meta.quickSteps) &&
      meta.quickSteps.length >= 1 &&
      meta.quickSteps.length <= 4 &&
      meta.quickSteps.every((x) => Number.isFinite(x) && x > 0) &&
      Array.isArray(meta.players),
    '房间设置无效',
  );
  const players = meta.players as Player[];
  validatePlayers(players, cfg.max_players);
  const byId = new Map(players.map((p) => [p.id, p]));
  for (const old of existing) {
    const edited = byId.get(old.id);
    if (!edited) players.push(old);
    else if (!('avatarUrl' in edited) && old.avatarUrl) edited.avatarUrl = old.avatarUrl;
  }
  validatePlayers(players, cfg.max_players);
  const host = typeof meta.hostClientId === 'string' ? meta.hostClientId.slice(0, 128) : '';
  await q(
    `update public.rooms set players=$2::text::jsonb,title=$3,initial_score=$4,
   quick_steps=$5::text::jsonb,host_client_id=case when $6 then $7 else host_client_id end,
   updated_at=(extract(epoch from clock_timestamp())*1000)::bigint where room_code=$1`,
    code,
    JSON.stringify(players),
    meta.title,
    meta.initialScore,
    JSON.stringify(meta.quickSteps),
    creating,
    host,
  );
}

export async function score(q: Query, req: Row, cfg: Limits): Promise<Row> {
  const { action, code } = req;
  check(typeof code === 'string' && /^[A-Z0-9]{4,12}$/.test(code), '房间码无效');
  let seat: Access;
  if (action === 'create') {
    check(code.length === 6, '请使用六位房间码');
    const [{ n }] = await q<{ n: number }>(
      "select count(*)::int n from playbox_private.score_state where managed or touched>now()-interval '7 days'",
    );
    check(n < cfg.max_rooms, '有效房间已满');
    check(
      (
        await q(
          'insert into public.rooms(room_code) values($1) on conflict do nothing returning room_code',
          code,
        )
      ).length,
      '房间码已占用',
    );
    if (cfg.maintenance && cfg.locked)
      await q('update playbox_private.score_state set managed=true where code=$1', code);
    [seat] = await q<Access>(
      'insert into playbox_private.room_access(code,is_host) values($1,true) returning *',
      code,
    );
    await editSettings(q, code, req.meta, [], cfg, true);
  } else {
    const [room] = await q<{ players: Player[] }>(
      'select players from public.rooms where room_code=$1 for update',
      code,
    );
    check(room, '房间不存在或已过期');
    [seat] = await q<Access>(
      'select * from playbox_private.room_access where code=$1 and ticket=$2',
      code,
      uuid(req.ticket) ? req.ticket : null,
    );
    if (!seat) {
      check(action === 'join', '请重新加入房间');
      const [{ n }] = await q<{ n: number }>(
        'select count(*)::int n from playbox_private.room_access where code=$1',
        code,
      );
      check(n < 64, '房间设备数已满');
      [seat] = await q<Access>(
        'insert into playbox_private.room_access(code) values($1) returning *',
        code,
      );
    }
    if (action === 'leave') {
      check(!seat.is_host, '请保留房主凭证');
      await q('delete from playbox_private.room_access where ticket=$1', seat.ticket);
      return { left: true };
    }
    if (action === 'push') return push(q, code, req.events, room.players, cfg);
    if (action === 'meta') {
      check(seat.is_host, '仅房主可管理房间');
      await editSettings(q, code, req.meta, room.players, cfg, false);
    }
    if (action === 'profile') {
      const p = req.player;
      check(object(p) && id(p.id), '玩家编号无效');
      const old = room.players.find((x) => x.id === p.id);
      if (!seat.player_id) {
        check(!old, '已有席位请由房主修改');
        await q(
          'update playbox_private.room_access set player_id=$1 where ticket=$2',
          p.id,
          seat.ticket,
        );
        room.players.push({ ...p, active: true } as Player);
      } else {
        check(old && seat.player_id === p.id, '只能修改自己的席位');
        check(typeof p.name === 'string');
        old.name = p.name;
        old.avatarUrl = p.avatarUrl;
      }
      validatePlayers(room.players, cfg.max_players);
      await q(
        'update public.rooms set players=$2::text::jsonb, updated_at=(extract(epoch from clock_timestamp())*1000)::bigint where room_code=$1',
        code,
        JSON.stringify(room.players),
      );
    }
  }
  return snapshot(q, 'sync', code, seat.ticket, action !== 'join');
}
