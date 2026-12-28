import { id, object, type Query, type Row, type Transaction } from './db.ts';

// Each bucket has a fixed window starting with the first accepted request.
async function takeFeedbackSlot(q: Query, bucket: string, seconds: number, limit: number) {
  const rows = await q(
    `insert into playbox_private.rate_limits as l (bucket,tick,used)
     values ($1,now(),1)
     on conflict(bucket) do update set
       tick=case when l.tick<=now()-make_interval(secs=>$2) then now() else l.tick end,
       used=case when l.tick<=now()-make_interval(secs=>$2) then 1 else l.used+1 end
     where l.used<$3 or l.tick<=now()-make_interval(secs=>$2)
     returning used`,
    bucket, seconds, limit,
  );
  return rows.length > 0;
}

export async function submitFeedback(
  transaction: Transaction, req: Row, headers: Headers, token: string,
) {
  const title = typeof req.title === 'string' ? req.title.trim() : '';
  const detail = typeof req.detail === 'string' ? req.detail.trim() : '';
  if (!title || title.length > 80 || !detail || detail.length > 1000 || !id(req.device))
    return { status: 400, body: { error: '请填写标题（最多 80 字）和问题描述（最多 1000 字）' } };
  if (!token) return { status: 503, body: { error: '反馈服务暂未开启' } };

  // Commit the quota and release the DB connection before contacting GitHub.
  const device = req.device;
  const quota = await transaction(async (q) => {
    const [cfg] = await q<{ enabled: boolean; source_header: string | null }>(
      'select enabled,source_header from playbox_private.service_config',
    );
    if (!cfg?.enabled) return { disabled: true };
    const source = (cfg.source_header && headers.get(cfg.source_header)) || device;
    const [key] = await q<{ bucket: string }>(
      "select 'feedback:'||left(md5(salt::text||$1),4) as bucket from playbox_private.service_config",
      source,
    );
    const allowed = await takeFeedbackSlot(q, key.bucket, 60, 1)
      && await takeFeedbackSlot(q, 'feedback:global', 3600, 20);
    return { allowed };
  });
  if (quota.disabled) return { status: 503, body: { error: '反馈服务维护中' } };
  if (!quota.allowed) return { status: 429, body: { error: '反馈过于频繁，请稍后重试' } };

  // Treat user content as plain text. Never forward device identifiers or extra fields.
  const summary = title.replace(/\s+/g, ' ').replace(/@/g, '＠').replace(/#/g, '＃');
  const text = detail.replace(/\r\n?/g, '\n').replace(/^/gm, '    ');
  try {
    const response = await fetch('https://api.github.com/repos/dayun25/playbox/issues', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'playbox-feedback',
        'X-GitHub-Api-Version': '2026-03-10',
      },
      body: JSON.stringify({ title: '[问题反馈] ' + summary, body: '来自大云的百宝箱应用内反馈。\n\n' + text }),
    });
    if (response.status === 201) {
      const issue: unknown = await response.json();
      if (object(issue) && typeof issue.number === 'number' && Number.isSafeInteger(issue.number) && issue.number > 0)
        return { status: 200, body: { number: issue.number } };
    } else {
      await response.body?.cancel();
      console.error('GitHub issue creation failed', response.status);
      return { status: 502, body: { error: 'GitHub 未接受反馈，请稍后重试' } };
    }
  } catch {
    // A timeout can occur after creation. Do not automatically resubmit.
  }
  return { status: 502, body: { error: '未能确认 GitHub 提交结果，请稍后查看问题列表' } };
}
