import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../supabase/functions/playbox/handler.ts';

const db = new PGlite();
await db.exec('create role anon; create role authenticated');
await db.exec(readFileSync('docs/memfire_setup.sql', 'utf8'));
const transaction = (work) => db.transaction((tx) =>
  work(async (sql, ...params) => (await tx.query(sql, params)).rows));
const handler = createHandler(transaction, ['public'], 0, 'mock-token');
const unconfigured = createHandler(transaction, ['public']);
const submit = (fields = {}, handle = handler, headers = {}) => handle(
  new Request('https://local.invalid/functions/v1/playbox', {
    method: 'POST',
    headers: { apikey: 'public', ...headers },
    body: JSON.stringify({
      service: 'feedback',
      req: { action: 'submit', device: 'dev_local', title: '  计分 @user #42  ',
        detail: '第一行\r\n@user ![image](url)', ticket: 'private', ...fields },
    }),
  }),
);

const originalFetch = globalThis.fetch;
const originalError = console.error;
const logs = [];
console.error = (...args) => logs.push(args);
const calls = [];
let upstream = 201;
globalThis.fetch = async (url, init) => {
  calls.push({ url, ...init });
  if (!upstream) throw new Error('private network details');
  return Response.json({ number: 123, message: 'private' }, { status: upstream });
};
try {
  assert.equal((await submit({}, handler, { apikey: 'wrong' })).status, 401);
  assert.equal((await submit({}, unconfigured)).status, 503);
  for (const invalid of [{ title: ' ' }, { detail: null }, { detail: 'a'.repeat(1001) },
    { title: 'a'.repeat(81) }, { device: '' }, { action: 'create' }])
    assert.equal((await submit(invalid)).status, 400);
  assert.equal(calls.length, 0);

  const ok = await submit();
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { number: 123 });
  assert.equal(calls[0].url, 'https://api.github.com/repos/dayun25/playbox/issues');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, 'Bearer mock-token');
  assert.deepEqual(JSON.parse(calls[0].body), {
    title: '[问题反馈] 计分 ＠user ＃42',
    body: '来自大云的百宝箱应用内反馈。\n\n    第一行\n    @user ![image](url)',
  });
  assert.equal((await submit()).status, 429);
  assert.equal(calls.length, 1);
  await db.exec("update playbox_private.rate_limits set tick=now()-interval '61 seconds'");
  upstream = 403;
  const failure = await submit();
  assert.equal(failure.status, 502);
  assert.doesNotMatch(await failure.text(), /private|mock-token/);
  assert.deepEqual(logs, [['GitHub issue creation failed', 403]]);
  assert.equal((await submit()).status, 429);
  assert.equal(calls.length, 2);
  await db.exec(`update playbox_private.rate_limits set used=20 where bucket='feedback:global';
    delete from playbox_private.rate_limits where bucket <> 'feedback:global'`);
  assert.equal((await submit({ device: 'another' })).status, 429);
  assert.equal(calls.length, 2);
  await db.exec(`update playbox_private.rate_limits set tick=now()-interval '61 minutes';
    update playbox_private.service_config set source_header='x-test-source'`);
  upstream = 0;
  const headers = { 'x-test-source': 'same-source' };
  const timeout = await submit({}, handler, headers);
  assert.equal(timeout.status, 502);
  assert.doesNotMatch(await timeout.text(), /private/);
  assert.equal((await submit({ device: 'changed' }, handler, headers)).status, 429);
  assert.equal(calls.length, 3);
  console.log('Feedback validation, GitHub payload, quotas and failure handling passed.');
} finally {
  globalThis.fetch = originalFetch;
  console.error = originalError;
  await db.close();
}
