import daily from './stories/daily';
import travel from './stories/travel';
import stage from './stories/stage';
import clues from './stories/clues';

export const levels = ['轻松', '进阶', '烧脑'] as const;
export const styles = ['常规', '悬疑惊悚'] as const;
type Level = (typeof levels)[number];
type Style = (typeof styles)[number];
type Row = readonly [number, Level, Style, string, string, string, string];

const books: Record<string, readonly Row[]> = {
  舞台竞技: stage,
  日常反转: daily,
  奇妙线索: clues,
  旅途见闻: travel,
};

export const soupThemes = Object.keys(books);
// Saved playlists refer to stable IDs, independently of how the four books are grouped.
export const stories = Object.entries(books)
  .flatMap(([theme, rows]) =>
    rows.map(([id, level, style, title, puzzle, hint, answer]) => ({
      id,
      theme,
      level,
      style,
      title,
      puzzle,
      hint,
      answer,
    })),
  )
  .sort((a, b) => a.id - b.id);

export function storyIds(theme: string, level = '', style = '') {
  return stories
    .filter(
      (s) =>
        (!theme || s.theme === theme) && (!level || s.level === level) && (!style || s.style === style),
    )
    .map((s) => s.id);
}

// Extend a valid older shuffle without moving the current story or replaying finished ones.
export function restoreOrder(
  ids: number[],
  prior: number[],
  index: number,
  shuffle: (ids: number[]) => number[],
) {
  const remaining = new Set(ids);
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= prior.length ||
    !prior.every((id) => remaining.delete(id))
  )
    return [];
  return [...prior, ...shuffle([...remaining])];
}
