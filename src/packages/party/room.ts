import { getMemfireConfig } from '@/shared/utils/memfireConfig';
export interface Seat {
  id: string;
  name: string;
  host: boolean;
  alive: boolean;
  voted: boolean;
  word: string | null;
  spy: boolean | null;
}
export interface Session {
  code: string;
  ticket: string;
}
export interface Room extends Session {
  players: Seat[];
  me: string;
  turn: number;
  phase: 'playing' | 'waiting' | 'finished';
  word: string | null;
  notice: string;
  winner: string | null;
}
export type Action =
  'create' | 'join' | 'read' | 'kick' | 'leave' | 'close' | 'start' | 'vote' | 'reset';
export function requestRoom(
  action: Action,
  params: Partial<Session> & { turn?: number; target?: string; name?: string },
) {
  const { url, anonKey } = getMemfireConfig();
  return new Promise<Room | { left: true }>((resolve, reject) => {
    if (!url || !anonKey)
      return reject(new Error('尚未配置联机服务，请先配置 Supabase 地址和公开密钥。'));
    uni.request({
      url: url + '/rest/v1/rpc/play_undercover',
      method: 'POST',
      timeout: 8000,
      header: {
        apikey: anonKey,
        Authorization: 'Bearer ' + anonKey,
        'Content-Type': 'application/json',
      },
      data: { req: { action, ...params } },
      success(res) {
        const data = res.data as any;
        if (res.statusCode === 200 && (data?.left || (data?.ticket && Array.isArray(data.players))))
          resolve(data);
        else
          reject(
            new Error(
              res.statusCode === 404
                ? '服务端缺少卧底房间，请执行 docs/undercover.sql'
                : data?.code === 'P0001'
                  ? data.message
                  : '连接失败，请检查联机服务配置',
            ),
          );
      },
      fail() {
        reject(new Error('网络不稳定，请检查连接后重试'));
      },
    });
  });
}
