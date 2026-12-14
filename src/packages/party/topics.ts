// Only deck labels and sizes belong in the client.
export const themes = ['美食饮品', '生活百货', '自然万物', '出行娱乐'];
export const questionsPerTheme = 100;
const pageSize = 20;
export const questionGroups = Array.from({ length: Math.ceil(questionsPerTheme / pageSize) }, (_, page) => {
  const start = page * pageSize + 1;
  const end = Math.min(start + pageSize - 1, questionsPerTheme);
  return {
    label: start + '–' + end,
    numbers: Array.from({ length: end - start + 1 }, (_, index) => start + index),
  };
});
