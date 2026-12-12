import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

for (const target of process.argv.slice(2)) {
  const root = join('dist', 'build', target);
  const files = readdirSync(root, { recursive: true }).filter(name => /.(js|wxml|html)$/.test(name));
  if (!files.length) throw new Error('Missing build: ' + root);
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8')
      .replace(/\u([da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (/playbox_timing_v1|查看耗时|最近操作耗时|测试延迟|本机诊断/.test(text)) {
      throw new Error('Development diagnostics in release: ' + file);
    }
  }
  console.log(target, 'has no development timing panel or timing cache');
}
