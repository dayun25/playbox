import type { Seat } from './room';

export function personalResult(winner: string | null, player?: Pick<Seat, 'spy' | 'alive'>) {
  if (!winner) return;
  const side = winner === '平民' ? '好人' : winner;
  if (player?.spy == null) return { tone: 'neutral', role: '', title: side + '获胜' };
  const role = player.spy ? '卧底' : '好人';
  if (role !== side) return { tone: 'defeat', role, title: player.spy ? '失败！卧底暴露' : '失败！卧底获胜' };
  const message = player.spy && player.alive ? '成功潜伏' : side + '获胜';
  return { tone: 'victory', role, title: '胜利！' + message };
}

export function splitVoteNotice(notice: string) {
  const [outcome, detail] = notice.split('\n得票明细\n');
  return { outcome, rows: detail ? detail.split('\n') : [] };
}

export function voteResult(
  notice: string,
  winner: string | null,
  showRole: boolean,
  victimRole?: string | null,
  spyCount = 1,
) {
  const suffix = ' 出局';
  const name = notice.endsWith(suffix) ? notice.slice(0, -suffix.length) : '';
  // Older, single-spy rooms do not send the eliminated player's role.
  const role = showRole && name
    ? victimRole ?? (spyCount === 1 ? (winner === '平民' ? '卧底' : '平民') : null)
    : null;
  const side = role === '平民' ? '好人' : role === '卧底' ? '卧底' : '玩家';
  const title = name ? side + '出局' : notice;
  const text = name ? title + ' · ' + name : title;
  const tone = role === '平民' ? 'civilian' : role === '卧底' ? 'spy' : 'neutral';
  return { title, name, text, tone };
}
