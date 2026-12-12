import type { Query } from './db.ts';

// Per invocation, with no request body, SQL text, room identifiers or credentials.
export function measure(start: number, service: string, op: string, first: boolean, sampleRate: number) {
  const id = crypto.randomUUID().slice(0, 12);
  const txStart = performance.now();
  let began = false;
  let beginMs = 0,
    sqlMs = 0,
    sqlCalls = 0,
    sqlBatches = 0,
    pending = 0,
    dbStart = 0,
    finishStart = 0;
  let longestMs = 0,
    slowestBatch = 0;
  function entered(raw: Query): Query {
    began = true;
    beginMs = performance.now() - txStart;
    return async <T>(sql: string, ...args: (string | number | boolean | null)[]) => {
      sqlCalls++;
      if (pending++ === 0) {
        dbStart = performance.now();
        sqlBatches++;
      }
      try {
        return await raw<T>(sql, ...args);
      } finally {
        if (--pending === 0) {
          const duration = performance.now() - dbStart;
          sqlMs += duration;
          if (duration > longestMs) {
            longestMs = duration;
            slowestBatch = sqlBatches;
          }
        }
      }
    };
  }
  function response(
    body: Record<string, unknown>,
    status: number,
    headers: Record<string, string>,
    errorCode?: string,
  ) {
    const now = performance.now();
    if (!began) beginMs = now - txStart;
    const total = now - start;
    const finishMs = finishStart ? now - finishStart : 0;
    const times = {
      edge: total,
      begin: beginMs,
      sql: sqlMs,
      finish: finishMs,
      app: Math.max(0, total - beginMs - sqlMs - finishMs),
    };
    const round = (n: number) => Math.round(n * 10) / 10;
    const timing = Object.entries(times)
      .map(([key, n]) => key + ';dur=' + round(n))
      .join(', ');
    if (first || op === 'ping' || total >= 750 || status >= 400 || Math.random() < sampleRate) {
      const log = {
        event: 'playbox_perf',
        id,
        service,
        op,
        status,
        first,
        edgeMs: round(total),
        beginMs: round(beginMs),
        sqlMs: round(sqlMs),
        finishMs: round(finishMs),
        appMs: round(times.app),
        sqlCalls,
        sqlBatches,
        slowestBatch,
        longestMs: round(longestMs),
        errorCode,
      };
      if (status >= 500) console.error(JSON.stringify(log));
      else console.info(JSON.stringify(log));
    }
    return Response.json(body, {
      status,
      headers: {
        ...headers,
        'Server-Timing': timing,
        'X-Playbox-Id': id,
        'Access-Control-Expose-Headers': 'Server-Timing, X-Playbox-Id',
      },
    });
  }
  return {
    entered,
    response,
    finishing() {
      finishStart = performance.now();
    },
  };
}
