// Run with @electric-sql/pglite available in the module search path.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
const install = readFileSync('docs/undercover.sql', 'utf8');
await db.exec("create table public.rooms(room_code text primary key); insert into public.rooms values ('keep');");
await db.exec(install);
const tables = await db.query(`select relname, relrowsecurity from pg_class
  where relnamespace='playbox_private'::regnamespace and relkind='r'`);
assert.equal(tables.rows.length, 3);
assert.ok(tables.rows.every((t) => t.relrowsecurity));
for (const role of ['anon', 'authenticated']) {
  await db.exec(`set role ${role}`);
  for (const table of ['rooms', 'seats', 'creation_budget']) {
    await assert.rejects(db.query(`select * from playbox_private.${table}`), /permission denied/);
    await assert.rejects(db.query(`delete from playbox_private.${table}`), /permission denied/);
  }
  await db.exec('reset role');
}
await db.exec('set role anon');
async function call(action, { code, ticket, turn } = {}, args = {}) {
  const res = await db.query('select public.play_undercover($1) as state', [
    JSON.stringify({ action, code, ticket, turn, ...args }),
  ]);
  return res.rows[0].state;
}
const host = await call('create', {}, { name: '甲' });
await db.exec('reset role');
await db.exec(install);
await db.exec('set role authenticated');
assert.equal((await call('read', host)).me, host.me);
await db.exec('set role anon');
await assert.rejects(call('create', {}, { name: '乙', extra: 'x'.repeat(2048) }), /大小异常/);
// Hold the clock window open across a minute boundary in the test.
await db.exec(`reset role;
  update playbox_private.creation_budget set used=60,minute_start=now()+interval '1 minute';
  set role anon;`);
await assert.rejects(call('create', {}, { name: '乙' }), /过于频繁/);
const seats = [host];
for (const name of ['乙', '丙', '丁']) seats.push(await call('join', { code: host.code }, { name }));
await assert.rejects(call('start', seats[1]), /仅房主/);
await assert.rejects(call('read', { code: host.code }), /座位/);
await call('start', host);
const readAll = () => Promise.all(seats.map((s) => call('read', s)));
const game = await readAll();
for (const player of game) {
  assert.ok(player.word);
  assert.ok(player.players.every((p) => !p.ticket && p.spy === null && p.word === null));
}
const spy = game.find((s) => game.filter((t) => s.word === t.word).length === 1);
assert.ok(spy);
const vote = (s, t) => call('vote', s, { target: t.me });
await vote(game[0], game[1]);
await assert.rejects(vote(game[0], game[2]), /不能投票/);
for (let i = 1; i < 4; i++) await vote(game[i], game[(i + 1) % 4]);
await assert.rejects(vote(game[0], game[1]), /进度/);
const next = await readAll();
assert.match(next[0].notice, /平局/);
for (const p of next) await vote(p, p.me === spy.me ? next.find((t) => t.me !== p.me) : spy);
const end = await call('read', host);
assert.equal(end.winner, '平民');
assert.equal(end.players.find((p) => p.spy).id, spy.me);
const lobby = await call('reset', end);
assert.equal(lobby.word, null);
await call('start', lobby);
const replay = await readAll();
const civilians = replay.filter((s) => replay.filter((t) => s.word === t.word).length === 3);
assert.equal(civilians.length, 3);
for (const target of civilians.slice(0, 2)) {
  const round = await readAll();
  const active = round.filter((s) => s.players.find((p) => p.id === s.me).alive);
  for (const voter of round) {
    if (!active.includes(voter)) {
      await assert.rejects(vote(voter, target), /不能投票/);
    } else {
      await vote(voter, voter.me === target.me ? active.find((p) => p !== voter) : target);
    }
  }
}
const finish = await call('read', host);
assert.equal(finish.winner, '卧底');
const waiting = await call('reset', finish);
await call('kick', waiting, { target: seats[1].me });
await assert.rejects(call('read', seats[1]), /座位/);
await assert.rejects(call('start', waiting), /4 人/);
await call('close', await call('read', host));
await assert.rejects(call('read', host), /不存在/);
await db.exec(`reset role;
  update playbox_private.creation_budget set minute_start=now()-interval '2 minutes';
  insert into playbox_private.rooms(code) select i::text from generate_series(100000,100999) i;
  set role anon;`);
await assert.rejects(call('create', {}, { name: '乙' }), /数量已达上限/);
await db.exec(`reset role;
  update playbox_private.rooms set expires=now()-interval '1 minute' where code='100000';
  set role anon;`);
assert.ok((await call('create', {}, { name: '乙' })).ticket);
await db.exec('reset role');
assert.deepEqual((await db.query('select * from public.rooms')).rows, [{ room_code: 'keep' }]);
assert.equal((await db.query('select count(*)::int as n from playbox_private.rooms')).rows[0].n, 1000);
console.log('Undercover checks passed');
await db.close();
