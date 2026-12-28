export const NICKNAME_LIMIT = 8;

export function normalizeNickname(value: string) {
  return Array.from(value.trim()).slice(0, NICKNAME_LIMIT).join('').trimEnd();
}
