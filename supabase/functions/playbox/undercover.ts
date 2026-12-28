import { check, checkNickname, finish, uuid, type Query, type Row, type Limits } from './db.ts';
import { decks } from './decks.ts';

const pairs = Array.from(decks.values()).flat();
// Keep in sync with PRESET_AVATARS. The upgrade test checks both sides of this boundary.
const presetCount = 192;
function dealPair(req: Row) {
  const theme = req.theme ?? '';
  const question = req.question ?? 0;
  const deck = theme === '' ? pairs : typeof theme === 'string' && decks.get(theme);
  check(
    deck &&
      typeof question === 'number' &&
      Number.isInteger(question) &&
      question >= 0 &&
      question <= deck.length &&
      (theme || !question),
    '请选择有效主题和题号',
  );
  return deck[question ? question - 1 : pick(deck.length)];
}

function pick(n: number) {
  return Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * n);
}
interface Seat {
  id: string;
  name: string;
  alive: boolean;
  vote: string | null;
  host: boolean;
  ticket: string;
}
interface Room {
  phase: string;
  turn: number;
  spies: string[];
}

function castVote(
  q: Query,
  code: string,
  players: Seat[],
  spies: string[],
  me: Seat,
  target: unknown,
) {
  check(me.alive && !me.vote, '当前不能投票');
  const alive = players.filter((p) => p.alive);
  check(uuid(target) && target !== me.id && alive.some((p) => p.id === target), '请选择其他在场玩家');
  me.vote = target;
  if (alive.some((p) => !p.vote))
    return q('update playbox_private.seats set vote=$1,last_seen=clock_timestamp() where id=$2', target, me.id);
  return settleRound(q, code, alive, spies, me.id);
}

function settleRound(q: Query, code: string, alive: Seat[], spies: string[], actor: string, retired?: Seat) {
  const totals = new Map<string, number>();
  for (const p of alive) if (p.vote) totals.set(p.vote, (totals.get(p.vote) || 0) + 1);
  const top = Math.max(...totals.values());
  const leaders = alive.filter((p) => totals.get(p.id) === top);
  const victim = retired ?? (leaders.length === 1 ? leaders[0] : null);
  const remaining = alive.filter(p => p !== victim);
  const spyCount = remaining.filter(p => spies.includes(p.id)).length;
  const winner = !victim ? null : !spyCount ? '平民' : spyCount * 2 >= remaining.length ? '卧底' : null;
  const victimRole = victim ? (spies.includes(victim.id) ? '卧底' : '平民') : null;
  // The snapshot already carries notice. Keep it readable for older clients.
  const displayName = (p: Seat) => p.name.replace(/[\r\n]+/g, ' ');
  const outcome = victim ? (retired ? '离线 · ' : '') + displayName(victim) + ' 出局' : '最高票平局，讨论后重新投票';
  const tally = alive
    .map((p) => ({ name: displayName(p), count: totals.get(p.id) ?? 0 }))
    .sort((a, b) => b.count - a.count);
  const rows = tally.map(({ name, count }) => name + ' · ' + count + ' 票');
  const notice = retired ? outcome : [outcome, '得票明细', ...rows].join('\n');
  const names = new Map(alive.map(p => [p.id, displayName(p)]));
  const ballots = alive.flatMap(p => p.vote ? [{ from: displayName(p), to: names.get(p.vote) }] : []);
  // Last vote: write the result directly, without first persisting a vote we would immediately clear.
  return q(
    `with clear_votes as (
      update playbox_private.seats set vote=null,alive=case when id=$2 then false else alive end,
        last_seen=case when id=$8 then clock_timestamp() else last_seen end where room=$1
    ) update playbox_private.rooms set turn=turn+1,notice=$3,winner=$4,phase=$5,
      vote_history=vote_history || jsonb_build_array(
        $6::text::jsonb || case when reveal_votes then jsonb_build_object('ballots',$7::text::jsonb)
        else '{}'::jsonb end
      ) where code=$1`,
    code,
    victim?.id || null,
    notice,
    winner,
    winner ? 'finished' : 'playing',
    JSON.stringify({ outcome, victimRole, winner, tally, ...(retired ? { retired: true } : {}) }),
    JSON.stringify(ballots),
    actor,
  );
}

export async function undercover(q: Query, req: Row, cfg: Limits): Promise<Row> {
  const op = String(req.action);
  const name = typeof req.name === 'string' ? req.name.trim() : '';
  const avatar = req.avatar ?? '';
  if (op === 'create' || op === 'join' || op === 'profile')
    checkNickname(name);
  if (op === 'create' || op === 'join') {
    check(
      typeof avatar === 'string' &&
        avatar.length <= 24000 &&
        (!avatar ||
          (/^preset:(?:0|[1-9]\d*)$/.test(avatar) && Number(avatar.slice(7)) < presetCount) ||
          /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)),
      '头像格式无效',
    );
  }
  if (op === 'create') {
    // Creation quota locks serialize capacity checks. The room and its host are inserted together.
    const [seat] = await q<{ room: string | null; ticket: string | null; at_capacity: boolean }>(
      `
      with expired as (
        delete from playbox_private.rooms where code in
          (select code from playbox_private.rooms where expires<=now() limit 50 for update skip locked)
      ), capacity as (
        select count(*) >= $2::int as at_capacity from playbox_private.rooms where expires>now()
      ), room as (
        insert into playbox_private.rooms(code)
          select candidate from unnest(string_to_array($1,',')) candidate
          where not (select at_capacity from capacity)
            and not exists(select from playbox_private.rooms where code=candidate)
          limit 1 on conflict do nothing returning code
      ), host as (
        insert into playbox_private.seats(room,name,host,avatar) select code,$3,true,$4 from room returning room,ticket
      ) select at_capacity,host.room,host.ticket from capacity left join host on true`,
      Array.from({ length: 8 }, () => String(100000 + pick(900000))).join(','),
      cfg.max_rooms,
      name,
      String(avatar),
    );
    check(!seat.at_capacity, '房间数量已达上限，请稍后再试');
    check(seat.room && seat.ticket, '分配房间码失败，请重试');
    return finish(q, 'party', op, seat.room, seat.ticket);
  }
  const code = req.code;
  check(typeof code === 'string' && /^\d{6}$/.test(code), '房间码无效');
  const room = cfg.room as unknown as Room | null;
  check(room, '房间不存在或已过期');
  if (op === 'join') {
    check(room.phase === 'waiting', '游戏已开始，请等待下一局');
    const [seat] = await q<Seat>(
      `insert into playbox_private.seats(room,name,avatar)
      select $1,$2,$3 where (select count(*) from playbox_private.seats where room=$1)<12
      on conflict(room,name) do nothing returning ticket`,
      code,
      name,
      String(avatar),
    );
    check(seat, '房间已满或昵称已被使用');
    return finish(q, 'party', op, code, seat.ticket);
  }
  const players = await q<Seat>(
    'select id,name,host,ticket,alive,vote from playbox_private.seats where room=$1',
    code,
  );
  const writes: Promise<unknown>[] = [];
  const me = players.find((p) => p.ticket === req.ticket);
  check(me, '座位已失效');
  check(req.turn === room.turn, '进度已更新，请刷新');
  if (op !== 'vote' && op !== 'leave' && op !== 'profile') check(me.host, '仅房主可操作');
  switch (op) {
    case 'retire': {
      check(room.phase === 'playing' && uuid(req.target), '不能移出该玩家');
      const target = players.find(p => p.id === req.target && !p.host && p.alive && !p.vote);
      check(target, '该玩家已投票或不在场，请刷新');
      // Lock the seat so a reconnect racing the confirmation is seen before retirement.
      const [offline] = await q(
        "select id from playbox_private.seats where room=$1 and id=$2 and last_seen < now()-interval '90 seconds' for update",
        code, target.id,
      );
      check(offline, '玩家已恢复连接，请刷新');
      writes.push(settleRound(q, code, players.filter(p => p.alive), room.spies, me.id, target));
      break;
    }
    case 'profile':
      check(!players.some((p) => p.id !== me.id && p.name === name), '昵称已被使用');
      writes.push(q('update playbox_private.seats set name=$1,last_seen=clock_timestamp() where room=$2 and id=$3', name, code, me.id));
      break;
    case 'close':
      writes.push(q('delete from playbox_private.rooms where code=$1', code));
      break;
    case 'kick':
    case 'leave': {
      check(room.phase === 'waiting', '请先回到等待室');
      const target = op === 'leave' ? me.id : req.target;
      check(uuid(target) && players.some((p) => p.id === target && !p.host), '房主请解散房间');
      writes.push(
        q('delete from playbox_private.seats where room=$1 and id=$2 and not host', code, target),
      );

      break;
    }
    case 'reset':
      writes.push(q('update playbox_private.seats set alive=true,vote=null where room=$1', code));
      writes.push(
        q(
          "update playbox_private.rooms set phase='waiting',game_mode='classic',turn=turn+1,spy=null,extra_spies='{}',common_word=null,odd_word=null,notice='',winner=null,reveal_votes=false,vote_history='[]' where code=$1",
          code,
        ),
      );
      break;
    case 'start': {
      check(room.phase === 'waiting' && players.length >= 4, '等待室满 4 人才能开始');
      const max = players.length >= 9 ? 3 : players.length >= 6 ? 2 : 1;
      // Old clients only understand one spy. Auto uses the locked roster at deal time.
      const count = req.spyCount === 'auto' ? max : req.spyCount === undefined ? 1 : req.spyCount;
      check(typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= max,
        '当前人数可选 1～' + max + ' 名卧底');
      const pool = players.map(p => p.id);
      const spies = Array.from({ length: count }, () => pool.splice(pick(pool.length), 1)[0]);
      const mode = req.mode === undefined ? 'classic' : req.mode;
      check(mode === 'classic' || mode === 'informed' || mode === 'blank', '请选择有效的游戏模式');
      const pair = dealPair(req),
        side = pick(2);
      writes.push(
        q(
          "update playbox_private.rooms set phase='playing',turn=turn+1,common_word=$2,odd_word=$3,spy=$4,game_mode=$5,reveal_votes=$6,vote_history='[]',extra_spies=$7::text::uuid[] where code=$1",
          code,
          pair[side],
          mode === 'blank' ? null : pair[1 - side],
          spies[0],
          mode,
          req.revealVotes === true,
          '{' + spies.slice(1).join(',') + '}',
        ),
      );
      break;
    }
    case 'vote':
      check(room.phase === 'playing', '当前不能投票');
      writes.push(castVote(q, code, players, room.spies, me, req.target));
      break;
    default:
      check(false, '未知操作');
  }
  const cached = typeof req.rosterTag === 'string' && req.rosterTag.length === 32
    ? { rosterTag: req.rosterTag, baseTurn: room.turn,
        historyLength: typeof req.historyLength === 'number' ? req.historyLength : undefined }
    : undefined;
  return finish(q, 'party', op, code, me.ticket, writes, cached);
}
