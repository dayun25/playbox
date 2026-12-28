// Called only by check-concurrency.mjs in its disposable local database.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function testPages(db, handler) {
  const { chromium } = await import(
    process.env.PLAYBOX_BROWSER_DRIVER
      ? pathToFileURL(process.env.PLAYBOX_BROWSER_DRIVER).href
      : 'playwright-core'
  );
  const root = path.resolve(process.env.PLAYBOX_H5_DIR || 'dist/build/h5');
  const origin = 'https://playbox.invalid';
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--disable-background-networking',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  const listeners = new Set(),
    errors = [];
  const tap = (p, text) => p.getByText(text, { exact: true }).first().tap();
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const faults = new Map();
  let broadcasts = 0,
    lostReplies = 0,
    skipped = 0;
  async function open(url, name) {
    const p = await browser.newPage({
      viewport: { width: 360, height: 610 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
    });
    const fault = {};
    faults.set(p, fault);
    p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() =>
      Object.defineProperty(navigator, 'share', {
        value: async ({ url }) => {
          window.invite = url;
        },
      }),
    );
    await p.routeWebSocket('**/*', (ws) => {
      const sub = { ws, fault };
      ws.onMessage((raw) => {
        const f = JSON.parse(raw);
        if (f.event === 'phx_join') {
          sub.topic = f.topic;
          listeners.add(sub);
        }
        ws.send(
          JSON.stringify({ topic: f.topic, event: 'phx_reply', ref: f.ref, payload: { status: 'ok' } }),
        );
        if (f.event === 'phx_join' && f.topic.startsWith('realtime:signals_'))
          ws.send(JSON.stringify({ topic: f.topic, event: 'system', payload: { status: 'ok' } }));
      });
      ws.onClose(() => listeners.delete(sub));
    });
    await p.route('**/*', async (route) => {
      const request = route.request(),
        u = new URL(request.url());
      if (u.origin === origin) {
        const file = path.resolve(
          root,
          '.' + (u.pathname === '/' ? '/index.html' : decodeURIComponent(u.pathname)),
        );
        if (!file.startsWith(root + path.sep)) return route.abort();
        return route.fulfill({ path: file });
      }
      if (u.hostname !== 'local.invalid' || request.method() !== 'POST') return route.abort();
      const body = request.postDataJSON(),
        q = body.req;
      if (fault.offline || fault.drop === q.action) {
        fault.drop = null;
        return route.abort();
      }
      let result,
        status = 200;
      if (q.action === 'read' || q.action === 'sync') {
        [{ result }] = await db.unsafe('select public.playbox_read($1::text::jsonb) result', [
          JSON.stringify(q),
        ]);
      } else {
        const reply = await handler(
          new Request('https://local.invalid/', {
            method: 'POST',
            headers: { apikey: 'local-test' },
            body: JSON.stringify(body),
          }),
        );
        result = await reply.json();
        status = reply.status;
      }
      if (fault.lose === q.action && status === 200) {
        fault.lose = null;
        lostReplies++;
        if (q.action === 'push') fault.offline = true;
        return route.abort();
      }
      if (fault.lag && q.action === 'read') {
        fault.lag = false;
        await wait(1200);
      }
      return route.fulfill({ status, json: result, headers: { 'access-control-allow-origin': '*' } });
    });
    await p.goto(url);
    await p.locator('.wx-nick-input input').fill(name);
    await tap(p, url.includes('?') ? '确认并加入' : '保存名片');
    return p;
  }
  async function invite(p) {
    await p
      .getByText(/邀请好友进房/)
      .first()
      .tap();
    return p.evaluate(() => window.invite);
  }
  try {
    await db
      .unsafe(
        `
      create schema realtime;
      create function realtime.send(jsonb,text,text,boolean) returns void language sql
        as 'select pg_notify(''room_test'', $3)';
      create function public.notify_test() returns trigger language plpgsql as $$
      begin perform pg_notify('room_test','signals_'||new.signal::text); return new; end $$;
      create trigger score_test after update on public.playbox_signals for each row execute function public.notify_test();
    `,
      )
      .simple();
    await db.listen('room_test', (channel) => {
      for (const { topic, ws, fault } of listeners) {
        if (topic !== 'realtime:' + channel) continue;
        if (fault.mute || fault.offline) {
          skipped++;
          continue;
        }
        const msg = channel.startsWith('party_')
          ? { topic, event: 'broadcast', payload: { event: 'changed' } }
          : {
              topic,
              event: 'postgres_changes',
              payload: { data: { record: { signal: channel.slice(8) } } },
            };
        // Duplicate every signal and never send authoritative data over the socket.
        ws.send(JSON.stringify(msg));
        ws.send(JSON.stringify(msg));
        broadcasts++;
      }
    });
    const host = await open(origin + '/#/packages/party/undercover', '甲');
    await tap(host, '创建联机房间');
    const link = await invite(host);
    const guests = await Promise.all(['乙', '丙', '丁', '戊', '己'].map((n) => open(link, n)));
    const all = [host, ...guests];
    await host.locator('.seat').nth(5).waitFor();
    await tap(host, '开始发牌 · 2 名卧底');
    await Promise.all(all.map((p) => p.getByText('已连接', { exact: true }).waitFor()));
    faults.get(host).lag = true;
    await tap(host, '刷新');
    const loading = host.locator('.room-status.busy');
    await loading.waitFor();
    assert.equal(await loading.innerText(), '刷新中');
    assert.notEqual(await loading.evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
    await loading.waitFor({ state: 'hidden' });
    const summary = host.locator('.game-summary');
    assert.match(await summary.innerText(), /2 卧底 · 4 好人/);
    assert.equal(await host.locator('.game-rules').count(), 0);
    await summary.tap();
    await host.locator('.game-rules').getByText(/匿名投票/).waitFor();
    await summary.tap();
    await host.locator('.game-rules').waitFor({ state: 'hidden' });
    assert.equal(await host.locator('.seat').getByText('改名', { exact: true }).count(), 1);
    async function vote(p, cancel = false) {
      const i = await p
        .locator('.seat')
        .evaluateAll((rows) => rows.findIndex((r) => r.innerText.includes('（我）')));
      assert.ok(i >= 0);
      const index = (i + 1) % 6;
      const target = p.locator('.seat').nth(index);
      await target.getByText('投票', { exact: true }).tap();
      const dialog = p.getByRole('dialog');
      await dialog.getByText('本轮匿名投票，提交后不能改票。').waitFor();
      const name = await dialog.locator('#vote-name').innerText();
      assert.ok((await target.innerText()).includes(`${index + 1}. ${name}`));
      if (cancel) {
        await dialog.getByText('取消', { exact: true }).tap();
        await dialog.waitFor({ state: 'hidden' });
        return;
      }
      await dialog.getByText(`确认投给 ${index + 1} 号`, { exact: true }).tap();
    }
    await vote(host, true);
    faults.get(host).drop = 'vote';
    await vote(host);
    await host.getByText(/这次没投成功/).waitFor();
    faults.get(guests[0]).mute = true;
    faults.get(host).lose = 'vote';
    await vote(host);
    await host.getByText(/本轮已投票/).waitFor();
    await host.reload();
    await host.getByText(/本轮已投票/).waitFor();
    await guests[0].locator('.voted').first().waitFor();
    faults.get(guests[0]).mute = false;
    await Promise.all(guests.map(p => vote(p)));
    await Promise.all(all.map((p) => tap(p, '进入下一轮')));
    await Promise.all(all.map(p => vote(p)));
    await host.setViewportSize({ width: 568, height: 320 });
    for (const p of all) {
      const dialog = p.getByRole('dialog');
      await dialog.getByText('最高票平局，讨论后重新投票').waitFor();
      const next = dialog.getByText('进入下一轮', { exact: true });
      const box = await next.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= p.viewportSize().height);
      if (p === host) {
        const body = dialog.locator('.result-body');
        assert.ok(await body.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          return el.scrollTop > 0;
        }));
        assert.deepEqual(await next.boundingBox(), box);
      }
      await next.tap();
      await dialog.waitFor({ state: 'hidden' });
      await tap(p, '查看各轮 ↓');
      assert.equal(await p.locator('.round').count(), 2);
      assert.equal(await p.locator('.direction').count(), 0);
    }
    console.log(
      '6 clients: lost request, lost vote acknowledgement, reload, missing and duplicate hints, two concurrent ties passed',
    );
    const a = await open(origin + '/#/packages/scoreboard/pages/lobby/index', '计分甲');
    await tap(a, '创建联机房间');
    const b = await open(await invite(a), '计分乙');
    await Promise.all([a, b].map((p) => p.locator('.duel-score').waitFor()));
    const score = (p, n) =>
      p.waitForFunction((n) => Number(document.querySelector('.duel-score')?.innerText.trim()) === n, n);
    faults.get(a).lose = 'push';
    await tap(a, '给 +1');
    await score(b, -1);
    await a.locator('.pending-strip').waitFor();
    for (let i = 0; i < 9; i++) await tap(a, '给 +1');
    await score(a, 10);
    await a.reload();
    await score(a, 10);
    faults.get(a).offline = false;
    await a.evaluate(() => window.dispatchEvent(new Event('online')));
    await a.locator('.pending-strip').waitFor({ state: 'hidden' });
    await score(b, -10);
    await Promise.all(
      [a, b].map(async (p) => {
        for (let i = 0; i < 12; i++) await tap(p, '给 +1');
      }),
    );
    await Promise.all([a, b].map((p) => p.locator('.pending-strip').waitFor({ state: 'hidden' })));
    await Promise.all([score(a, 10), score(b, -10)]);
    const [check] = await db.unsafe(
      "select count(*)::int n from public.score_events where room_code not like 'LOAD0%'",
    );
    assert.equal(check.n, 34);
    await tap(a, '⚙️');
    await tap(a, '结束记分并归档');
    await tap(a, '确定');
    await Promise.all([a, b].map((p) => p.getByText('已归档 · 记分暂停', { exact: true }).waitFor()));
    assert.equal(await b.getByText('给 +1', { exact: true }).count(), 0);
    await tap(a, '查看结算');
    await a.evaluate(() => {
      window.invite = null;
    });
    await a.getByText(/分享账单给好友/).tap();
    assert.ok(await a.evaluate(() => window.invite?.includes('?r=')));
    await a.locator('.modal-mask .close-x').first().tap();
    await tap(a, '恢复记分');
    await tap(a, '确定');
    await Promise.all([score(a, 10), score(b, -10)]);
    await tap(a, '给 +1');
    await score(b, -11);
    await tap(a, '📜 流水');
    await a.getByText('撤销', { exact: true }).first().tap();
    await tap(a, '确定');
    await score(b, -10);
    await b.reload();
    await score(b, -10);
    await a.reload();
    await score(a, 10);
    const [final] = await db.unsafe(
      "select count(*)::int n from public.score_events where room_code not like 'LOAD0%'",
    );
    assert.equal(final.n, 36);
    assert.equal(lostReplies, 2);
    assert.ok(skipped > 0 && broadcasts > 0);
    assert.deepEqual(errors, []);
    console.log(
      '2 clients: 36 unique operations, lost ack, offline reload, transfers, archive, reopen and undo passed',
      { broadcasts, skipped },
    );
  } finally {
    listeners.clear();
    await browser.close();
  }
}
