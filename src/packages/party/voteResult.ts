export function splitVoteNotice(notice: string) {
  const [outcome, detail] = notice.split('\n得票明细\n');
  return { outcome, rows: detail ? detail.split('\n') : [] };
}

export function voteResultText(notice: string, winner: string | null, showRole: boolean, victimRole?: string | null) {
  if (!showRole || !notice.endsWith(' 出局')) return notice;
  // Older, single-spy rooms do not send the eliminated player's role.
  return notice + '（' + (victimRole ?? (winner === '平民' ? '卧底' : '平民')) + '）';
}
