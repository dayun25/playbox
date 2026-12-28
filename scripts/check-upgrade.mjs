import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const run = (name) => db.exec(readFileSync('docs/' + name + '.sql', 'utf8'));
const stage = (name) => run('v2.1/' + name);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
import { createHandler } from '../supabase/functions/playbox/handler.ts';
import { questionCounts } from '../src/packages/party/topics.ts';
import { PRESET_AVATARS } from '../src/shared/utils/avatars.ts';
const handler = createHandler(
  (work) =>
    db.transaction(async (tx) => {
      await tx.exec('set local role none');
      const result = await work(async (text, ...values) => (await tx.query(text, values)).rows);
      await tx.exec('set local role anon');
      return result;
    }),
  ['test'],
  1, // Assert measurements for every operation, without production sampling.
);
const perf = new Map();
const originalInfo = console.info;
console.info = (text) => {
  const entry = JSON.parse(text);
  assert.equal(entry.event, 'playbox_perf');
  assert.doesNotMatch(text, /ticket|players|secret|target|word|name|NEW123|BEFORE|test|sqltext/i);
  perf.set(entry.id, entry);
};
async function call(action, args = {}, fn = 'score_service') {
  const req = { action, device: 'test', ...args };
  if (action === 'sync' || action === 'read')
    return (await one('select public.playbox_read($1) as body', [JSON.stringify(req)])).body;
  const response = await handler(
    new Request('https://example.invalid/functions/v1/playbox', {
      method: 'POST',
      headers: { apikey: 'test' },
      body: JSON.stringify({ service: fn === 'score_service' ? 'score' : 'party', req }),
    }),
  );
  const result = await response.json();
  assert.notEqual(response.status, 503, JSON.stringify(result));
  const id = response.headers.get('x-playbox-id');
  const entry = perf.get(id);
  assert.ok(entry);
  assert.equal(entry.op, action);
  assert.equal(entry.status, response.status);
  assert.equal(response.headers.has('server-timing'), false);
  assert.doesNotMatch(response.headers.get('access-control-expose-headers'), /server-timing/i);
  for (const field of ['edgeMs','beginMs','sqlMs','finishMs','appMs']) {
    assert.ok(Number.isFinite(entry[field]) && entry[field] >= 0);
    assert.equal(Object.hasOwn(result,field), false);
  }
  if (response.ok && ['create', 'join', 'vote'].includes(action)) {
    assert.ok(entry.sqlBatches <= (action === 'create' ? 4 : 3), JSON.stringify(entry));
    assert.ok(entry.sqlCalls <= 7, JSON.stringify(entry));
  }
  return result;
}
await db.exec('create role anon;create role authenticated;create publication supabase_realtime');
await db.exec(readFileSync('scripts/fixtures/score-v1.sql', 'utf8'));
await run('undercover');
await db.exec(`grant select,insert,update on public.rooms to anon,authenticated;
 grant select,insert on public.score_events to anon,authenticated;
 insert into public.rooms(room_code,updated_at) values ('BEFORE',1);
 insert into public.score_events select 'old_'||n,'BEFORE',jsonb_build_object('id','old_'||n,'createdAt',1),1 from generate_series(1,1010) n;
`);
const baseline = () =>
  one(
    "select (select to_jsonb(r) from public.rooms r where room_code='BEFORE') room, (select md5(string_agg(e::text,',' order by id)) from public.score_events e where room_code='BEFORE') history",
  );
const old = await baseline();
await stage('00_precheck');
const from01 = process.argv.includes('--from-01');
const migration = from01 ? '01B_edge_bridge' : '01_security_upgrade';
let oldSeat;
let oldTicket;
if (from01) {
  await db.exec(readFileSync('scripts/fixtures/pre-edge-01.sql', 'utf8'));
  const legacy = async (req) =>
    (await one('select public.play_undercover($1) as r', [JSON.stringify(req)])).r;
  const host = await legacy({ action: 'create', name: '原房主' });
  for (const name of ['老玩家甲', '老玩家乙', '老玩家丙']) {
    await legacy({ action: 'join', code: host.code, name });
  }
  oldSeat = await legacy({ action: 'start', ticket: host.ticket, code: host.code, turn: 0 });
  assert.ok(oldSeat.word);
  oldTicket = (await one(`select public.score_service('{"action":"join","code":"BEFORE"}') as r`)).r
    .ticket;
  assert.ok(oldTicket);
}
await stage(migration);
await stage(migration);
// Reproduce an installed Edge project before the profile extension.
await db.exec('drop trigger party_seat_changed on playbox_private.seats; drop trigger party_revision on playbox_private.rooms');
await db.exec('alter table playbox_private.seats drop column avatar; alter table playbox_private.rooms drop column game_mode');
await stage('06_party_profile');
await stage('06_party_profile');
await db.exec('alter table playbox_private.rooms drop column reveal_votes, drop column vote_history');
await stage('07_vote_history');
await stage('07_vote_history');
await db.exec('alter table playbox_private.rooms drop column extra_spies');
await stage('08_multiple_spies');
await stage('08_multiple_spies');
await db.exec(`
 create schema realtime;
 create table realtime.notifications(payload jsonb, event text, topic text, private boolean);
 create function realtime.send(jsonb,text,text,boolean) returns void language sql as
 'insert into realtime.notifications values ($1,$2,$3,$4)';
`);
await stage('09_room_sync');
await stage('09_room_sync');
await db.exec(`alter table playbox_private.seats drop column last_seen;
  alter table playbox_private.rooms drop column sync_revision, drop column roster_revision`);
await stage('10_room_reliability');
await stage('10_room_reliability');
await stage('11_room_disclosure');
await stage('11_room_disclosure');
await stage('02_verify');
assert.deepEqual(await baseline(), old);
await db.exec('set role anon');
if (from01) {
  assert.ok((await one(`select public.score_service('{"action":"ping"}') as r`)).r.ok);
  assert.equal((await call('sync', { code: 'BEFORE', ticket: oldTicket })).events.length, 100);
  const { code, ticket, turn, word, players, me } = oldSeat;
  assert.equal((await call('read', { code, ticket }, 'party')).word, word);
  const voted = await call(
    'vote',
    { code, ticket, turn, target: players.find((p) => p.id !== me).id },
    'party',
  );
  assert.equal(voted.players.find((p) => p.id === me).voted, true);
}
await assert.rejects(db.exec('select public.cleanup_expired_rooms(1)'), /permission denied/);
await db.exec("insert into public.rooms(room_code) values ('DURING');reset role");
await stage('03_lockdown');
await stage('03_lockdown');
await stage('04_maintenance');
await db.exec('set role anon');
await assert.rejects(db.exec('select * from public.rooms'), /permission denied/);
if (from01) await assert.rejects(db.exec("select public.score_service('{}')"), /permission denied/);
await assert.rejects(db.exec('select * from playbox_private.room_access'), /permission denied/);
const prior = await call('join', { code: 'BEFORE' });
assert.ok(prior.ticket);
await db.exec('reset role');
await db.query("select playbox_private.restore_host('BEFORE',$1)", [prior.accessId]);
await db.exec('set role anon');
assert.equal((await call('sync', { code: 'BEFORE', ticket: prior.ticket })).host, true);
let page = prior,
  total = page.events.length;
while (page.more) {
  page = await call('sync', { code: 'BEFORE', ticket: prior.ticket, after: page.cursor });
  total += page.events.length;
}
assert.equal(total, 1010);
const code = 'NEW123';
const meta = {
  players: [{ id: 'p', name: '甲', active: true }],
  initialScore: 0,
  title: '新局',
  quickSteps: [1, 5],
};
const host = await call('create', { code, meta });
assert.ok(host.host, JSON.stringify(host));
assert.ok(host.playersTag);
assert.equal((await call('sync', { code, ticket: host.ticket, playersTag: host.playersTag })).meta.players, null);
const member = await call('join', { code });
assert.equal(member.host, false);
const maxName = '一二三四五六七八';
const tooLongName = maxName + '九';
assert.match((await call('profile', {
  code, ticket: member.ticket, player: { id: 'b', name: tooLongName },
})).error, /8 字昵称/);
assert.match((await call('meta', {
  code, ticket: host.ticket, meta: { ...meta, players: [{ ...meta.players[0], name: tooLongName }] },
})).error, /8 字昵称/);
assert.ok((await call('meta', { code, meta, ticket: member.ticket })).error);
assert.ok((await call('sync', { code, ticket: prior.ticket })).error);
assert.equal(
  (
    await call('profile', {
      code,
      ticket: member.ticket,
      player: { id: 'b', name: '乙', avatarUrl: 'https://example.invalid/photo' },
    })
  ).memberId,
  'b',
);
assert.ok(
  (await call('profile', { code, ticket: member.ticket, player: { id: 'p', name: '冒名' } })).error,
);
const afterEdit = await call('meta', {
  code,
  ticket: host.ticket,
  meta: { ...meta, players: [...meta.players, { id: 'b', name: '乙', active: true }] },
});
assert.equal(afterEdit.meta.players[1].avatarUrl, 'https://example.invalid/photo');
const events = [
  { type: 'delta', id: 'e_1', amount: 5, playerId: 'p', createdAt: 1 },
  { type: 'transfer', id: 'e_2', amountPerFrom: 1, toPlayerId: 'b', fromPlayerIds: ['p'], createdAt: 2 },
  { type: 'batch', id: 'e_3', deltas: { p: 5, b: 6 }, createdAt: 3 },
  { type: 'undo', id: 'e_4', targetEventId: 'e_3', createdAt: 4 },
];
for (let i = 0; i < 2; i++) {
  const res = await call('push', { code, events, ticket: member.ticket });
  assert.ok(!res.error, JSON.stringify(res));
  assert.deepEqual(res.acceptedIds, events.map(e=>e.id));
}
// If the last item conflicts, neither the earlier item nor the optimistic success counter may survive.
const mixed = await call('push', {
  code,
  ticket: host.ticket,
  events: [
    { ...events[0], id: 'should_rollback' },
    { ...events[0], amount: 55 },
  ],
});
assert.match(mixed.error, /冲突/);
const pulled = await call('sync', { code, ticket: host.ticket });
assert.deepEqual(pulled.events, events);
assert.equal(pulled.version,afterEdit.version+1,'one batch and its duplicate must signal exactly once');
assert.equal(pulled.archived, false);
assert.ok((await call('archive',{code,ticket:member.ticket,version:pulled.version})).error);
assert.ok((await call('archive',{code,ticket:host.ticket,version:pulled.version-1})).error);
assert.equal(
  (await call('sync', { code, ticket: host.ticket, version: pulled.version })).unchanged,
  true,
);
assert.ok(
  (
    await call('push', {
      code,
      events: [{ ...events[0], id: 'e_5', amount: 'abc' }],
      ticket: host.ticket,
    })
  ).error,
);
const last = await call('sync',{code,ticket:host.ticket});
const archived = await call('archive',{code,ticket:host.ticket,version:last.version});
assert.equal(archived.archived,true);
assert.ok((await call('push',{code,ticket:host.ticket,events:[{...events[0],id:'too_late'}]})).error);
assert.equal((await call('sync',{code,ticket:host.ticket})).events.length,last.events.length);
assert.equal((await call('reopen',{code,ticket:host.ticket,version:archived.version})).archived,false);
const uc = await call('create', { name: '房主', avatar: 'preset:12' }, 'play_undercover');
assert.ok(uc.ticket, JSON.stringify(uc));
assert.match((await call('join', { code: uc.code, name: '房主' }, 'play_undercover')).error, /昵称/);
await assert.rejects(db.exec("select public.play_undercover('{}')"), /permission denied/);
const party = (action, info) => call(action, info, 'party');
assert.match((await party('join', { code: uc.code, name: tooLongName })).error, /8 字昵称/);
assert.match((await party('join', { code: uc.code, name: '甲', avatar: 'https://example.invalid/photo' })).error, /头像/);
const presetCount = PRESET_AVATARS.length;
assert.match((await party('join', { code: uc.code, name: '甲', avatar: 'preset:' + presetCount })).error, /头像/);
const roster = [uc];
const lastPreset = 'preset:' + (presetCount - 1);
roster.push(await party('join', { code: uc.code, name: '乙', avatar: lastPreset }));
assert.equal(roster[1].players.find(p => p.id === roster[1].me).avatar, lastPreset);
const thumbnail = 'data:image/jpeg;base64,/9j/2Q==';
roster.push(await party('join', { code: uc.code, name: '丙', avatar: thumbnail }));
roster.push(await party('join', { code: uc.code, name: '丁' }));
assert.equal(roster[3].players.find(p => p.id === roster[2].me).avatar, thumbnail);
const card = (p, turn = 0) => ({ ticket: p.ticket, code: uc.code, turn });
assert.ok(uc.signal && uc.rosterTag);
const rename = (p, name, turn = 0) => party('profile', { ...card(p, turn), name, target: uc.me });
assert.equal((await rename(roster[1], maxName)).players.find(p => p.id === roster[1].me).name, maxName);
for (const invalid of ['  ', tooLongName, ' 房主 '])
  assert.match((await rename(roster[1], invalid)).error, /昵称/);
assert.ok((await rename({ticket: crypto.randomUUID()}, '无效')).error);
const renamed = await rename(roster[1], ' 小乙 ');
assert.equal(renamed.me, roster[1].me);
assert.equal(renamed.ticket, roster[1].ticket);
assert.equal(renamed.players.find(p => p.id === uc.me).name, '房主');
assert.equal((await party('read', card(uc))).players.find(p => p.id === renamed.me).name, '小乙');
assert.ok((await party('start', card(roster[1]))).error);
assert.equal(uc.players[0].avatar, 'preset:12');
for (const spyCount of [0, 2, -1, 1.2, '1'])
  assert.match((await party('start', { ...card(uc), spyCount })).error, /卧底/);
assert.ok((await party('start', { ...card(uc), mode: 'bogus' })).error);
assert.ok((await party('start', { ...card(uc), theme: '未知' })).error);
const lastHousehold = questionCounts['生活百货'];
assert.ok((await party('start', { ...card(uc), theme: '生活百货', question: lastHousehold + 1 })).error);
assert.equal((await party('start', { ...card(uc), theme: '生活百货', question: lastHousehold })).phase, 'playing');
const readAll = async () => Promise.all(roster.map((p) => party('read', card(p))));
const round = await readAll();
const cached = { ...card(uc), rosterTag: round[0].rosterTag, baseTurn: round[0].turn };
const withoutImages = await party('read', { ...cached, baseTurn: 0 });
assert.equal(withoutImages.cachedAvatars, true);
assert.ok(withoutImages.players.every(p => !('avatar' in p)));
assert.equal(withoutImages.etag, round[0].etag);
assert.equal((await party('read', { ...cached, rosterTag: 'expired' })).players[0].avatar, 'preset:12');
assert.ok(round.every(p => p.mode === 'classic' && p.myRole === null));
assert.deepEqual(new Set(round.map(p => p.word)), new Set(['投影仪', '电视机']));
assert.ok(round.every(p => p.players.find(s => s.id === uc.me).avatar === 'preset:12'));
assert.equal((await party('read', { ...card(uc), etag: round[0].etag })).unchanged, true);
assert.ok(
  round.every((p) => p.word && p.players.every((x) => x.word === null && !x.ticket && x.spy === null)),
);
const spy = round.find((p) => round.filter((x) => x.word === p.word).length === 1);
assert.ok(spy);
for (let i = 0; i < 4; i++) {
  const vote = { ...card(round[i], 1), target: round[(i + 1) % 4].me, revealVotes: true };
  const ack = await party('vote', i === 0 ? { ...vote, rosterTag: cached.rosterTag } : vote);
  if (i === 0) {
    assert.deepEqual(ack.votedIds, [uc.me]);
    assert.deepEqual(Object.keys(ack).sort(), ['etag','presence','revision','rosterTag','turn','votedIds']);
    assert.deepEqual(await party('read', cached), ack);
    assert.deepEqual(await party('read', { ...cached, etag: ack.etag }), { unchanged: true });
  }
  const reply = i === 0 ? await party('read', card(uc)) : ack;
  assert.equal(reply.revealVotes, false);
  assert.equal(reply.voteHistory.length, i === 3 ? 1 : 0);
  if (i === 0)
    assert.equal((await party('read', { ...card(uc), etag: round[0].etag })).players[0].voted, true);
  if (i === 0) assert.ok((await party('vote', vote)).error);
  if (i === 1) {
    const updated = await rename(roster[1], '乙同学', 1);
    assert.equal(updated.word, round[1].word);
    assert.ok(updated.players.some(p => p.id === updated.me && p.name === '乙同学' && p.voted));
    assert.notEqual(updated.rosterTag, cached.rosterTag);
    assert.ok((await party('read', cached)).players);
  }
  if (i < 3) assert.equal(reply.notice, '');
  else {
    assert.match(reply.notice, /平局/);
    assert.equal(reply.notice.match(/ · 1 票/g).length, 4);
    assert.ok((await readAll()).every(p => p.notice === reply.notice));
  }
}
for (const p of round)
  await party('vote', { ...card(p, 2), target: p === spy ? round.find((x) => x !== p).me : spy.me });
const finalVote = await party('read', card(uc));
assert.equal(finalVote.winner, '平民');
assert.equal(finalVote.voteHistory.length, 2);
assert.match(finalVote.voteHistory[0].outcome, /平局/);
assert.ok(finalVote.voteHistory.every(r => !('ballots' in r)));
assert.deepEqual(finalVote.voteHistory[1].tally.map(p => p.count), [3, 1, 0, 0]);
assert.ok((await readAll()).every(p => JSON.stringify(p.voteHistory) === JSON.stringify(finalVote.voteHistory)));
const spyName = finalVote.players.find(p => p.id === spy.me).name;
assert.deepEqual(finalVote.notice.split('\n').slice(0, 3),
  [spyName + ' 出局', '得票明细', spyName + ' · 3 票']);
assert.equal(finalVote.notice.match(/ · 0 票/g).length, 2);
await party('reset', card(uc, 3));
assert.match((await party('start', { ...card(uc, 4), mode: 'informed' })).error, /游戏模式/);
await party('start', { ...card(uc, 4), mode: 'classic', revealVotes: true });
const replay = await readAll();
assert.ok(replay.every(p => p.revealVotes && !p.voteHistory.length));
const civilians = replay.filter((p) => replay.filter((x) => x.word === p.word).length === 3);
assert.equal(civilians.length, 3);
assert.ok(replay.every(p => p.mode === 'classic' && p.myRole === null));
assert.ok(replay.every(p => p.players.every(s => s.spy === null && s.word === null)));
for (let i = 0; i < 2; i++) {
  const active = replay.filter((p) => !civilians.slice(0, i).includes(p));
  for (const [index, p] of active.entries()) {
    const response = await party('vote', {
      ...card(p, 5 + i),
      target: p === civilians[i] ? active.find((x) => x !== p).me : civilians[i].me,
    });
    if (index < active.length - 1) assert.equal(response.voteHistory.length, i);
  }
  const snapshot = await party('read', card(uc));
  const name = p => replay[0].players.find(s => s.id === p.me).name;
  const ballots = snapshot.voteHistory[i].ballots;
  assert.equal(ballots.length, active.length);
  for (const p of active) {
    const target = p === civilians[i] ? active.find(x => x !== p) : civilians[i];
    assert.ok(ballots.some(b => b.from === name(p) && b.to === name(target)));
  }
}
const lastThree = await party('read', card(uc));
assert.equal(lastThree.winner, '卧底');
assert.equal(lastThree.notice.split('\n').length, 5);
await party('reset', card(uc, 7));
await party('start', { ...card(uc, 8), mode: 'blank' });
const blankRound = await readAll();
assert.ok(blankRound.every(p => !p.revealVotes && !p.voteHistory.length));
const blanks = blankRound.filter(p => p.word === null);
assert.equal(blanks.length, 1);
const [blank] = blanks;
const others = blankRound.filter(p => p !== blank);
assert.ok(others[0].word && others.every(p => p.word === others[0].word));
assert.ok(blankRound.every(p => p.mode === 'blank' && p.myRole === null &&
  p.players.every(s => s.spy === null && s.word === null)));
assert.ok(!JSON.stringify(blank).includes(others[0].word));
assert.ok((await party('start', { ...card(uc, 9), mode: 'classic' })).error);
for (const p of blankRound)
  await party('vote', { ...card(p, 9), target: p === blank ? others[0].me : blank.me });
const reveal = await party('read', card(uc));
assert.equal(reveal.winner, '平民');
assert.equal(reveal.players.find(p => p.spy).id, blank.me);
assert.equal(reveal.players.find(p => p.spy).word, null);
const waiting = await party('reset', card(uc, 10));
assert.equal(waiting.notice, '');
assert.equal(waiting.mode, 'classic');
assert.equal(waiting.word, null);
for (const name of ['戊', '己']) roster.push(await party('join', { code: uc.code, name }));
assert.match((await party('start', { ...card(uc, 11), spyCount: 3 })).error, /卧底/);
async function eliminate(active, victim, turn) {
  let result;
  for (const voter of active) {
    const target = voter === victim ? active.find(p => p !== victim) : victim;
    result = await party('vote', { ...card(voter, turn), target: target.me });
  }
  active.splice(active.indexOf(victim), 1);
  return result;
}
await party('start', { ...card(uc, 11), spyCount: 2, mode: 'classic' });
const six = await readAll();
assert.ok(six.every(p => p.word && p.myRole === null));
const agents = six.filter(p => six.filter(other => other.word === p.word).length === 2);
assert.equal(agents.length, 2);
assert.equal(agents[0].word, agents[1].word);
assert.ok(six.every(p => p.spyCount === 2 && !p.spies && p.players.every(s => s.spy === null)));
const partial = await eliminate(six, agents[0], 12);
assert.equal(partial.winner, null);
for (const view of [partial, ...await readAll()]) {
  assert.ok(!('victimRole' in view.voteHistory[0]) && !('ballots' in view.voteHistory[0]));
  assert.ok(view.players.every(p => !p.eliminatedRole));
}
assert.ok(partial.players.filter(p => p.alive).every(p => !p.eliminatedRole && p.spy === null));
const won = await eliminate(six, agents[1], 13);
assert.equal(won.winner, '平民');
const recap = await party('read',{...card(uc), rosterTag:partial.rosterTag, baseTurn:13, historyLength:1});
assert.equal(recap.historyBase,0);
assert.deepEqual(recap.voteHistory.map(r=>r.victimRole),['卧底','卧底']);
assert.ok(recap.voteHistory.every(r=>!r.ballots));
assert.equal(won.players.filter(p => p.spy).length, 2);
assert.equal((await party('reset', card(uc, 14))).spyCount, 1);
for (const name of ['庚', '辛', '壬']) roster.push(await party('join', { code: uc.code, name }));
await party('start', { ...card(uc, 15), spyCount: 'auto', mode: 'blank', revealVotes:true });
const nine = await readAll();
assert.equal(nine.filter(p => p.word === null).length, 3);
for (let i = 0; i < 3; i++) {
  const step = await eliminate(nine, nine.find(p => p.word !== null), 16 + i);
  assert.equal(step.voteHistory[i].victimRole,'平民');
  assert.equal(step.voteHistory[i].ballots.length,9-i);
  assert.ok(step.players.filter(p => !p.alive).every(p => p.eliminatedRole === '平民'));
  assert.equal(step.winner, i === 2 ? '卧底' : null);
}
await party('reset', card(uc, 19));
await party('kick', { ...card(uc, 20), target: round[1].me });
assert.ok((await party('read', card(round[1]))).error);
// A missing heartbeat alone must never eliminate a player.
const deal = await party('start', card(uc, 20));
const target = round[2].me;
const retire = { ...card(uc, deal.turn), target };
async function ageHeartbeat(seconds) {
  await db.exec('reset role');
  await db.query("update playbox_private.seats set last_seen=now()-make_interval(secs=>$1) where id=$2",
    [seconds, target]);
  await db.exec('set role anon');
}
await ageHeartbeat(55);
const away = await party('read', card(uc));
assert.equal(away.presence[target], 'away');
assert.match((await party('retire', retire)).error, /恢复连接/);
await ageHeartbeat(61);
const offline = await party('read', { ...card(uc), etag: away.etag });
assert.equal(offline.presence[target], 'offline');
assert.equal(offline.turn, deal.turn);
assert.ok(offline.players.find(p => p.id === target).alive);
await party('read', card(round[2]));
assert.match((await party('retire', retire)).error, /恢复连接/);
await ageHeartbeat(61);
const retired = await party('retire', retire);
assert.equal(retired.players.find(p => p.id === target).alive, false);
assert.equal(retired.voteHistory.at(-1).retired, true);
assert.ok((await party('close', card(uc, retired.turn))).left);
await db.exec('reset role');
const hints = (await db.query('select * from realtime.notifications where topic=$1',['party_'+uc.signal])).rows;
assert.ok(hints.length > 15);
assert.ok(hints.every(h => h.event === 'changed' && !h.private && JSON.stringify(h.payload) === '{}'));
await db.exec('set role anon');
assert.equal((await handler(new Request('https://example.invalid', { method: 'POST' }))).status, 401);
assert.equal((await handler(new Request('https://example.invalid', { method: 'OPTIONS' }))).status, 204);
assert.equal(
  (
    await handler(
      new Request('https://example.invalid', {
        method: 'POST',
        headers: { apikey: 'test' },
        body: 'x'.repeat(65537),
      }),
    )
  ).status,
  400,
);
await db.exec(
  "reset role; update playbox_private.service_config set source_creates=1; update playbox_private.rate_limits set tick=now()+interval '1 minute'; set role authenticated",
);
assert.ok((await call('create', { code: 'RATE01', meta })).limited);
await db.exec(`reset role;
 update playbox_private.score_state set touched=now()-interval '20 days';
 update playbox_private.service_config set next_run=now();
 select playbox_private.prune();`);
assert.deepEqual(await baseline(), old);
assert.equal((await one("select count(*)::int n from public.rooms where room_code='NEW123'")).n, 0);
assert.equal((await one("select count(*)::int n from public.rooms where room_code='DURING'")).n, 1);
await stage('05_monitor');
assert.ok(
  (await one("select count(*)::int n from playbox_private.service_stats where outcome='limited'")).n > 0,
);
await stage('rollback');
await stage('rollback');
if (from01) {
  await db.exec('set role anon');
  const resumed = (
    await one('select public.play_undercover($1) as r', [
      JSON.stringify({
        action: 'read',
        code: oldSeat.code,
        ticket: oldSeat.ticket,
      }),
    ])
  ).r;
  assert.equal(resumed.word, oldSeat.word);
  assert.ok((await one(`select public.score_service('{"action":"ping"}') as r`)).r.ok);
  await assert.rejects(db.exec("select public.playbox_read('{}')"), /permission denied/);
  await db.exec('reset role');
}
await db.exec('set role anon; select * from public.rooms;reset role');
assert.deepEqual(await baseline(), old);
await stage(migration);
await stage('03_lockdown');
assert.deepEqual(await baseline(), old);
if (from01) console.log('01B verified with prior SQL, old credentials and in-progress game.');
console.info = originalInfo;
console.log(
  'Upgrade, rollback, 1010 historic events, permissions, quota, both games and maintenance passed.',
);
await db.close();
const fresh = new PGlite();
await fresh.exec('create role anon;create role authenticated;');
await fresh.exec(readFileSync('docs/memfire_setup.sql', 'utf8'));
await fresh.exec('set role anon');
assert.ok((await fresh.query("select public.playbox_read('{}') as s")).rows[0].s.error);
await assert.rejects(fresh.exec('select * from public.rooms'), /permission denied/);
await fresh.close();
console.log('Fresh install passed.');
