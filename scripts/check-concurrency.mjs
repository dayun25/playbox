// Run against disposable local PostgreSQL only. Never accept a remote DSN.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { createHandler } from '../supabase/functions/playbox/handler.ts';

const { default: postgres } = await import(
  process.env.PLAYBOX_PG_DRIVER ? pathToFileURL(process.env.PLAYBOX_PG_DRIVER).href : 'postgres'
);
const cfg = {
  host: '127.0.0.1',
  port: Number(process.env.PGPORT || 55487),
  user: 'playbox_test',
  password: process.env.PGPASSWORD,
  ssl: false,
  prepare: false,
  onnotice() {},
};
const admin = postgres({ ...cfg, database: 'postgres', max: 1 });
const database = 'playbox_test_' + crypto.randomUUID().replaceAll('-', '');
const db = postgres({ ...cfg, database, max: 32 });
let created = false,
  requests = 0,
  inflight = 0,
  peak = 0;
const info = console.info;
const handler = createHandler(
  (work) =>
    db.begin(async (tx) => {
      peak = Math.max(peak, ++inflight);
      try {
        return await work((query, ...args) => tx.unsafe(query, args).execute());
      } finally {
        inflight--;
      }
    }),
  ['local-test'],
  0,
);
async function call(service, action, input, allowConflict = false) {
  requests++;
  const req = { action, device: input.ticket || input.name || input.code, ...input };
  const r = await handler(
    new Request('https://local.invalid/', {
      method: 'POST',
      headers: { apikey: 'local-test' },
      body: JSON.stringify({ service, req }),
    }),
  );
  const result = await r.json();
  if (!r.ok && !(allowConflict && r.status === 400))
    throw Error(service + '/' + action + ' ' + r.status + ' ' + result.error);
  return result;
}
async function read(action, input) {
  const [{ body }] = await db.unsafe('select public.playbox_read($1::text::jsonb) body', [
    JSON.stringify({ action, ...input }),
  ]);
  assert.ok(!body.error, body.error);
  return body;
}
// Verify the real per-room budget before raising it for the throughput fixture.
async function rateLimitRecovery() {
  const code = 'CAP001';
  const host = await call('score', 'create', {
    code,
    meta: {
      title: code,
      initialScore: 0,
      quickSteps: [1],
      players: [{ id: 'p', name: 'host', active: true }],
    },
  });
  const batch = Array.from({ length: 40 }, (_, i) => ({
    type: 'delta',
    playerId: 'p',
    amount: 1,
    id: 'cap_' + i,
    createdAt: i + 1,
  }));
  const send = (events) => call('score', 'push', { code, ticket: host.ticket, events });
  for (let j = 0; j < 3; j++) await send(batch.map((e) => ({ ...e, id: e.id + '_' + j })));
  await assert.rejects(send(batch), /429/);
  const [before] = await db`select count(*)::int n from public.score_events where room_code=${code}`;
  assert.equal(before.n, 120);
  // Both the per-device and room buckets advance with a minute boundary.
  await db`update playbox_private.rate_limits set tick=now()-interval '1 minute'`;
  await send(batch);
  await send(batch);
  const [after] = await db`select count(*)::int n from public.score_events where room_code=${code}`;
  assert.equal(after.n, 160);
  await db`delete from public.rooms where room_code=${code}`;
}
const card = ({ code, ticket }) => ({ code, ticket });
const times = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

async function party(n) {
  const host = await call('party', 'create', { name: 'host' + n });
  const code = host.code;
  const joins = await times(14, (i) => call('party', 'join', { code, name: 'seat' + n + '_' + i }, true));
  const seats = [host, ...joins.filter((j) => j.ticket)];
  assert.equal(seats.length, 12);
  const deal = await call('party', 'start', { ...card(host), turn: 0, spyCount: 3, revealVotes: true });
  const order = deal.players.map((p) => seats.find((s) => s.me === p.id));
  for (let turn = 1; turn <= 6; turn++) {
    const votes = order.map((p, i) => ({ ...card(p), turn, target: order[(i + 1) % 12].me }));
    // Two submissions per user, including competing final votes. Drop every first response.
    const replies = await Promise.all([...votes, ...votes].map((v) => call('party', 'vote', v, true)));
    assert.equal(replies.filter((r) => !r.error).length, 12);
    const snapshots = await Promise.all(seats.map((s) => read('read', card(s))));
    for (const r of snapshots) {
      assert.equal(r.turn, turn + 1);
      assert.equal(r.voteHistory.length, turn);
      assert.deepEqual(r.voteHistory, snapshots[0].voteHistory);
      assert.equal(r.voteHistory.at(-1).ballots.length, 12);
      assert.ok(r.voteHistory.at(-1).tally.every((p) => p.count === 1));
      assert.ok(r.players.every((p) => p.alive && !p.voted && p.spy === null));
    }
    const incremental = await read('read', {
      ...card(host),
      rosterTag: deal.rosterTag,
      historyLength: turn - 1,
      baseTurn: turn,
    });
    assert.equal(incremental.historyBase, turn - 1);
    assert.deepEqual(incremental.voteHistory, [snapshots[0].voteHistory.at(-1)]);
    assert.ok((await call('party', 'vote', votes[0], true)).error);
  }
  const victim = seats[1];
  const retire = { ...card(host), turn: 7, target: victim.me };
  await db`update playbox_private.seats set last_seen=now()-interval '55 seconds' where id=${victim.me}`;
  const away = await read('read', card(host));
  assert.equal(away.presence[victim.me], 'away');
  assert.ok((await call('party', 'retire', retire, true)).error);
  const expire = () =>
    db`update playbox_private.seats set last_seen=now()-interval '100 seconds' where id=${victim.me}`;
  await expire();
  const gone = await read('read', { ...card(host), etag: away.etag });
  assert.equal(gone.presence[victim.me], 'offline');
  assert.equal(gone.revision, away.revision);
  assert.ok((await call('party', 'retire', { ...retire, ticket: seats[2].ticket }, true)).error);
  // A heartbeat already in progress wins over a stale removal dialog.
  let removal;
  await db.begin(async (tx) => {
    await tx`update playbox_private.seats set last_seen=now() where id=${victim.me}`;
    removal = call('party', 'retire', retire, true);
    await tx`select pg_sleep(0.06)`;
  });
  assert.ok((await removal).error);
  await call('party', 'vote', { ...card(host), turn: 7, target: seats[2].me });
  await expire();
  const race = await Promise.all([
    call('party', 'retire', retire, true),
    call('party', 'vote', { ...card(victim), turn: 7, target: host.me }, true),
  ]);
  assert.equal(race.filter((r) => !r.error).length, 1);
  const state = await read('read', card(host));
  if (state.turn === 8) {
    assert.ok(state.voteHistory.at(-1).retired);
    assert.equal(state.voteHistory.at(-1).ballots.length, 1);
    assert.equal(state.players.find((p) => p.id === victim.me).alive, false);
  } else {
    assert.equal(state.players.filter((p) => p.voted).length, 2);
    assert.ok((await call('party', 'retire', retire, true)).error);
  }
  await call('party', 'reset', { ...card(host), turn: state.turn });
  await call('party', 'start', { ...card(host), turn: state.turn + 1 });
  const newGame = await read('read', {
    ...card(host),
    rosterTag: deal.rosterTag,
    baseTurn: 7,
    historyLength: 6,
  });
  assert.equal(newGame.historyBase, 0);
  assert.deepEqual(newGame.voteHistory, []);
  assert.ok(newGame.players.every((p) => p.alive && !p.voted));
  await call('party', 'close', { ...card(host), turn: state.turn + 2 });
}

async function scoreboard(n) {
  const code = 'LOAD0' + n;
  const host = await call('score', 'create', {
    code,
    meta: {
      title: code,
      initialScore: 0,
      quickSteps: [1],
      players: [{ id: 'p', name: 'host', active: true }],
    },
  });
  const guests = await times(11, (i) => call('score', 'join', { code, device: code + i }));
  await times(11, (i) =>
    call('score', 'profile', {
      code,
      ticket: guests[i].ticket,
      player: { id: 'guest' + i, name: 'guest' + i, active: true },
    }),
  );
  const senders = [host, ...guests];
  const expected = new Map();
  async function burst(batch) {
    await times(12, async (i) => {
      const events = Array.from({ length: 10 }, (_, j) => ({
        id: code + '_' + batch + '_' + i + '_' + j,
        type: 'delta',
        playerId: 'p',
        amount: i + 1,
        createdAt: 100 + batch,
      }));
      for (const e of events) expected.set(e.id, e);
      const input = { code, ticket: senders[i].ticket, events };
      const receipts = await Promise.all([call('score', 'push', input), call('score', 'push', input)]);
      for (const receipt of receipts)
        assert.deepEqual(
          receipt.acceptedIds,
          events.map((e) => e.id),
        );
    });
  }
  await burst(1);
  const page = await read('sync', { code, ticket: host.ticket });
  assert.equal(page.events.length, 100);
  assert.equal(page.meta.players.length, 12);
  // Simulate advancing the version but losing page 2 before persisting it.
  const missing = await read('sync', {
    code,
    ticket: host.ticket,
    version: page.version,
    after: page.cursor,
  });
  assert.equal(missing.events.length, 20);
  assert.ok(missing.cursor > page.cursor);
  await burst(2);
  const reader = async (seat, i) => {
    // Reconnect half the devices after losing the first page.
    let cursor = i % 2 ? page.cursor : 0,
      version;
    const rows = i % 2 ? [...page.events] : [];
    do {
      const r = await read('sync', { code, ticket: seat.ticket, after: cursor });
      assert.ok(r.cursor > cursor);
      rows.push(...r.events);
      cursor = r.cursor;
      version = r.version;
      if (!r.more) break;
    } while (true);
    assert.equal(rows.length, expected.size);
    assert.deepEqual(new Map(rows.map((e) => [e.id, e])), expected);
    assert.ok((await read('sync', { code, ticket: seat.ticket, after: cursor, version })).unchanged);
  };
  await Promise.all(senders.map(reader));
  const conflict = { ...expected.values().next().value, amount: 99 };
  assert.ok(
    (
      await call(
        'score',
        'push',
        { code, ticket: host.ticket, events: [{ ...conflict, id: 'rollback_' + n }, conflict] },
        true,
      )
    ).error,
  );
  const [count] = await db`select count(*)::int n from public.score_events where room_code=${code}`;
  assert.equal(count.n, expected.size);
  const original = expected.values().next().value;
  const undo = { id: code + '_undo', createdAt: 300, type: 'undo', targetEventId: original.id };
  await times(12, (i) => call('score', 'push', { code, ticket: senders[i].ticket, events: [undo] }));
  const [confirmed] =
    await db`select count(*)::int n from public.score_events where room_code=${code} and id=${undo.id}`;
  assert.equal(confirmed.n, 1);
  // A close racing an incoming score must never silently accept both operations.
  const current = await read('sync', { code, ticket: host.ticket });
  const change = { ...original, id: code + '_race' };
  const [lock, write] = await Promise.all([
    call('score', 'archive', { code, ticket: host.ticket, version: current.version }, true),
    call('score', 'push', { code, ticket: senders[1].ticket, events: [change] }, true),
  ]);
  assert.notEqual(Boolean(lock.error), Boolean(write.error));
  const [row] =
    await db`select count(*)::int n from public.score_events where room_code=${code} and id=${change.id}`;
  assert.equal(row.n, write.error ? 0 : 1);
  if (!lock.error) await call('score', 'reopen', { code, ticket: host.ticket, version: lock.version });
  // An uncertain sender replays its original event, including after a reopen.
  await call('score', 'push', { code, ticket: senders[1].ticket, events: [change] });
  const [total] = await db`select count(*)::int n from public.score_events where room_code=${code}`;
  assert.equal(total.n, expected.size + 2);
}

try {
  await admin.unsafe('create database ' + database);
  created = true;
  const setup = postgres({ ...cfg, database, max: 1 });
  try {
    await setup.unsafe(readFileSync('docs/memfire_setup.sql', 'utf8')).simple();
  } finally {
    await setup.end();
  }
  console.info = () => {};
  await rateLimitRecovery();
  // Only raise the load fixture's write budgets, never those of a deployed service.
  await db.unsafe('update playbox_private.service_config set room_writes=2000,source_joins=200');
  await times(4, party);
  await times(4, scoreboard);
  assert.ok(peak >= 8);
  console.log({ requests, peak, rooms: 8, tieRounds: 24, uniqueEvents: 968 });
  if (process.argv.includes('--browser')) {
    const { testPages } = await import('./check-browser-recovery.mjs');
    await testPages(db, handler);
  }
} finally {
  console.info = info;
  await db.end({ timeout: 5 });
  if (created) await admin.unsafe('drop database ' + database);
  await admin.end();
}
