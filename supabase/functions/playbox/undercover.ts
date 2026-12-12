import { check, snapshot, uuid, type Query, type Row, type Limits } from './db.ts';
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

async function castVote(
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
  await q('update playbox_private.seats set vote=$1 where id=$2', target, me.id);
  me.vote = target;
  if (alive.some((p) => !p.vote)) return;
  const totals = new Map<string, number>();
  for (const p of alive) totals.set(p.vote!, (totals.get(p.vote!) || 0) + 1);
  const top = Math.max(...totals.values());
  const leaders = alive.filter((p) => totals.get(p.id) === top);
  let notice = '最高票平局，讨论后重新投票';
  let winner: string | null = null;
  if (leaders.length === 1) {
    const victim = leaders[0];
    notice = victim.name + ' 出局';
    await q('update playbox_private.seats set alive=false where id=$1', victim.id);
    if (victim.id === spy) winner = '平民';
    else if (alive.length - 1 <= 2) winner = '卧底';
  }
  await q('update playbox_private.seats set vote=null where room=$1', code);
  await q(
    'update playbox_private.rooms set turn=turn+1,notice=$2,winner=$3,phase=$4 where code=$1',
    code,
    notice,
    winner,
    winner ? 'finished' : 'playing',
  );
}

export async function undercover(q: Query, req: Row, cfg: Limits): Promise<Row> {
  const op = req.action;
  let code = req.code;
  if (op === 'create') {
    // The shared create counter already serializes capacity checks.
    await q(
      'delete from playbox_private.rooms where code in (select code from playbox_private.rooms where expires<=now() limit 50 for update skip locked)',
    );
    const [{ total }] = await q<{ total: number }>(
      'select count(*)::int total from playbox_private.rooms where expires>now()',
    );
    check(total < cfg.max_rooms, '房间数量已达上限，请稍后再试');
    code = null;
    for (let i = 0; i < 8; i++) {
      const next = String(100000 + pick(900000));
      if (
        (
          await q(
            'insert into playbox_private.rooms(code) values($1) on conflict do nothing returning code',
            next,
          )
        ).length
      ) {
        code = next;
        break;
      }
    }
    check(code, '分配房间码失败，请重试');
  }
  check(typeof code === 'string' && /^\d{6}$/.test(code), '房间码无效');
  // All state changes for a room run under one row lock, including the final ballot.
  const [room] = await q<Room>(
    'select phase,turn,spy from playbox_private.rooms where code=$1 and expires>now() for update',
    code,
  );
  check(room, '房间不存在或已过期');
  const players = await q<Seat>(
    'select id,name,host,ticket,alive,vote from playbox_private.seats where room=$1',
    code,
  );
  if (op === 'create' || op === 'join') {
    const name = typeof req.name === 'string' ? req.name.trim() : '';
    check(name && Array.from(name).length <= 10, '请输入 1～10 字昵称');
    check(room.phase === 'waiting', '游戏已开始，请等待下一局');
    check(players.length < 12, '房间已满');
    check(!players.some((p) => p.name === name), '昵称已被使用');
    const [seat] = await q<Seat>(
      'insert into playbox_private.seats(room,name,host) values($1,$2,$3) returning ticket',
      code,
      name,
      op === 'create',
    );
    return snapshot(q, 'read', code, seat.ticket);
  }
  const me = players.find((p) => p.ticket === req.ticket);
  check(me, '座位已失效');
  check(req.turn === room.turn, '进度已更新，请刷新');
  if (op !== 'vote' && op !== 'leave') check(me.host, '仅房主可操作');
  switch (op) {
    case 'close':
      await q('delete from playbox_private.rooms where code=$1', code);
      return { left: true };
    case 'kick':
    case 'leave': {
      check(room.phase === 'waiting', '请先回到等待室');
      const target = op === 'leave' ? me.id : req.target;
      check(uuid(target) && players.some((p) => p.id === target && !p.host), '房主请解散房间');
      await q('delete from playbox_private.seats where room=$1 and id=$2 and not host', code, target);
      if (op === 'leave') return { left: true };
      break;
    }
    case 'reset':
      await q('update playbox_private.seats set alive=true,vote=null where room=$1', code);
      await q(
        "update playbox_private.rooms set phase='waiting',turn=turn+1,spy=null,common_word=null,odd_word=null,notice='',winner=null where code=$1",
        code,
      );
      break;
    case 'start': {
      check(room.phase === 'waiting' && players.length >= 4, '等待室满 4 人才能开始');
      const pair = pairs[pick(pairs.length)],
        side = pick(2);
      await q(
        "update playbox_private.rooms set phase='playing',turn=turn+1,common_word=$2,odd_word=$3,spy=$4 where code=$1",
        code,
        pair[side],
        pair[1 - side],
        players[pick(players.length)].id,
      );
      break;
    }
    case 'vote':
      check(room.phase === 'playing', '当前不能投票');
      await castVote(q, code, players, room.spy, me, req.target);
      break;
    default:
      check(false, '未知操作');
  }
  return snapshot(q, 'read', code, me.ticket);
}
