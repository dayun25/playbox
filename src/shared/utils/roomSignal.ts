import type { MemfireConfig } from './memfireConfig';
import { pollDelay } from './rpc';

export function toRealtimeWsUrl(url: string, anonKey: string) {
  return url.replace(/^https:\/\//i, 'wss://') +
    '/realtime/v1/websocket?apikey=' + encodeURIComponent(anonKey) + '&vsn=1.0.0';
}

// A signal is only a hint to perform an authenticated read. Never consume game data here.
export function subscribeSignal(
  cfg: MemfireConfig,
  channel: { score: string } | { party: string },
  changed: () => void,
  status: (online: boolean) => void,
) {
  const party = 'party' in channel;
  const topic = 'realtime:' + (party ? 'party_' + channel.party : 'signals_' + channel.score);
  let socket: UniApp.SocketTask | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false, online = false, attempts = 0, seq = 0;

  function stop() {
    clearInterval(heartbeat);
    clearTimeout(watchdog);
    clearTimeout(retry);
    online = false;
    const prev = socket;
    socket = undefined;
    try { prev?.close({}); } catch {}
  }
  function lost() {
    if (closed) return;
    stop();
    status(false);
    retry = setTimeout(connect, pollDelay(0, ++attempts));
  }
  function send(event: string, payload: unknown) {
    const current = socket;
    const ref = String(++seq);
    try {
      current?.send({
        data: JSON.stringify({ topic: event === 'heartbeat' ? 'phoenix' : topic, event, payload, ref }),
        fail: () => { if (socket === current) lost(); },
      });
    } catch { lost(); }
    return ref;
  }
  function connect() {
    if (closed || !uni.connectSocket || !/^https:\/\//i.test(cfg.url)) return;
    try {
      const s = uni.connectSocket({ url: toRealtimeWsUrl(cfg.url, cfg.anonKey), complete() {} });
      socket = s;
      let joinRef = '', pingRef = '';
      watchdog = setTimeout(lost, 10000);
      s.onOpen(() => {
        if (socket !== s) return;
        const config = party
          ? { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false }
          : { postgres_changes: [{ event: 'UPDATE', schema: 'public', table: 'playbox_signals',
              filter: 'signal=eq.' + channel.score }] };
        joinRef = send('phx_join', { config });
      });
      s.onMessage(({ data }) => {
        if (socket !== s || typeof data !== 'string') return;
        let f;
        try { f = JSON.parse(data); } catch { return; }
        if (!f || (f.topic && f.topic !== topic && f.topic !== 'phoenix')) return;
        if (f.event === 'phx_error' || f.event === 'phx_close' || f.payload?.status === 'error') return lost();
        if (f.event === 'phx_reply' && pingRef && f.ref === pingRef) clearTimeout(watchdog);
        const joined = party ? f.event === 'phx_reply' && f.ref === joinRef : f.event === 'system';
        if (!online && joined && f.payload?.status === 'ok') {
          clearTimeout(watchdog);
          attempts = 0;
          online = true;
          heartbeat = setInterval(() => {
            watchdog = setTimeout(lost, 8000);
            pingRef = send('heartbeat', {});
          }, 18000);
          status(true);
          changed();
        } else if (party ? f.topic === topic && f.event === 'broadcast' && f.payload?.event === 'changed'
          : f.event === 'postgres_changes' && f.payload?.data?.record?.signal === channel.score) {
          changed();
        }
      });
      s.onClose(() => { if (socket === s) lost(); });
      s.onError(() => { if (socket === s) lost(); });
    } catch { lost(); }
  }
  connect();
  return () => { closed = true; stop(); };
}
