// Only deck labels and sizes belong in the client.
export const questionCounts: Record<string, number> = {
  美食饮品: 89,
  生活百货: 86,
  自然万物: 72,
  出行娱乐: 80,
  人间百态: 56,
  奇思妙想: 66,
};
export const themes = Object.keys(questionCounts);
export const totalQuestions = Object.values(questionCounts).reduce((sum, count) => sum + count, 0);

export function buildQuestionGroups(count: number) {
  const pageSize = 20;
  return Array.from({ length: Math.ceil(count / pageSize) }, (_, page) => {
    const start = page * pageSize + 1;
    const end = Math.min(start + pageSize - 1, count);
    return {
      label: start === end ? String(start) : start + '–' + end,
      numbers: Array.from({ length: end - start + 1 }, (_, i) => start + i),
    };
  });
}
