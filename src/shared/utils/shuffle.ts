export function shuffleIndices(indices: number[], rng?: () => number): number[] {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const arr = indices.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}
