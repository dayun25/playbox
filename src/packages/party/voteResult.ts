export function splitVoteNotice(notice: string) {
  const [outcome, detail] = notice.split('\n得票明细\n');
  return { outcome, rows: detail ? detail.split('\n') : [] };
}

export function voteResultText(notice: string, winner: string | null, showRole: boolean) {
  if (!showRole || !notice.endsWith(' 出局')) return notice;
  // With one spy, eliminating the spy immediately ends the game in a civilian win.
  return notice + (winner === '平民' ? '（卧底）' : '（平民）');
}
