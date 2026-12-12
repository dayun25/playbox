import { check, finish, uuid, type Query, type Row, type Limits } from './db.ts';
const pairs = [
  '豆浆/牛奶',
  '饺子/馄饨',
  '火锅/麻辣烫',
  '雨衣/雨伞',
  '地铁/高铁',
  '西瓜/哈密瓜',
  '咖啡/奶茶',
  '手套/袜子',
  '耳机/音箱',
  '煎饼/卷饼',
  '相声/小品',
  '月亮/太阳',
  '沙发/躺椅',
  '拖鞋/凉鞋',
  '酸奶/冰淇淋',
  '钢琴/吉他',
  '蜜蜂/蝴蝶',
  '电梯/扶梯',
  '牙膏/洗面奶',
  '橙子/橘子',
  '电影/电视剧',
  '围巾/领带',
  '闹钟/手表',
  '海豚/鲸鱼',
  '汉堡/三明治',
  '露营/野餐',
  '书包/行李箱',
  '元宵节/中秋节',
  '口红/唇膏',
  '红包/礼物',
].map((pair) => pair.split('/'));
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
  spy: string | null;
}

function castVote(
  q: Query,
  code: string,
  players: Seat[],
  spy: string | null,
  me: Seat,
  target: unknown,
) {
  check(me.alive && !me.vote, '当前不能投票');
  const alive = players.filter((p) => p.alive);
  check(uuid(target) && target !== me.id && alive.some((p) => p.id === target), '请选择其他在场玩家');
  me.vote = target;
  if (alive.some((p) => !p.vote))
    return q('update playbox_private.seats set vote=$1 where id=$2', target, me.id);
  const totals = new Map<string, number>();
  for (const p of alive) totals.set(p.vote!, (totals.get(p.vote!) || 0) + 1);
  const top = Math.max(...totals.values());
  const leaders = alive.filter((p) => totals.get(p.id) === top);
  const victim = leaders.length === 1 ? leaders[0] : null;
  const winner = victim?.id === spy ? '平民' : victim && alive.length <= 3 ? '卧底' : null;
  const notice = victim ? victim.name + ' 出局' : '最高票平局，讨论后重新投票';
  // Last vote: write the result directly, without first persisting a vote we would immediately clear.
  return q(
    `with clear_votes as (
      update playbox_private.seats set vote=null,alive=case when id=$2 then false else alive end where room=$1
    ) update playbox_private.rooms set turn=turn+1,notice=$3,winner=$4,phase=$5 where code=$1`,
    code,
    victim?.id || null,
    notice,
    winner,
    winner ? 'finished' : 'playing',
  );
}

export async function undercover(q: Query, req: Row, cfg: Limits): Promise<Row> {
  const op = String(req.action);
  const name = typeof req.name === 'string' ? req.name.trim() : '';
  if (op === 'create' || op === 'join')
    check(name && Array.from(name).length <= 10, '请输入 1～10 字昵称');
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
        insert into playbox_private.seats(room,name,host) select code,$3,true from room returning room,ticket
      ) select at_capacity,host.room,host.ticket from capacity left join host on true`,
      Array.from({ length: 8 }, () => String(100000 + pick(900000))).join(','),
      cfg.max_rooms,
      name,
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
      `insert into playbox_private.seats(room,name)
      select $1,$2 where (select count(*) from playbox_private.seats where room=$1)<12
      on conflict(room,name) do nothing returning ticket`,
      code,
      name,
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
  if (op !== 'vote' && op !== 'leave') check(me.host, '仅房主可操作');
  switch (op) {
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
          "update playbox_private.rooms set phase='waiting',turn=turn+1,spy=null,common_word=null,odd_word=null,notice='',winner=null where code=$1",
          code,
        ),
      );
      break;
    case 'start': {
      check(room.phase === 'waiting' && players.length >= 4, '等待室满 4 人才能开始');
      const pair = pairs[pick(pairs.length)],
        side = pick(2);
      writes.push(
        q(
          "update playbox_private.rooms set phase='playing',turn=turn+1,common_word=$2,odd_word=$3,spy=$4 where code=$1",
          code,
          pair[side],
          pair[1 - side],
          players[pick(players.length)].id,
        ),
      );
      break;
    }
    case 'vote':
      check(room.phase === 'playing', '当前不能投票');
      writes.push(castVote(q, code, players, room.spy, me, req.target));
      break;
    default:
      check(false, '未知操作');
  }
  return finish(q, 'party', op, code, me.ticket, writes);
}
