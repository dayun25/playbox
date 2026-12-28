// Single-file version for the Supabase dashboard. Preserve TypeScript and npm: imports.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import ts from 'typescript';
const files = ['db', 'timing', 'score', 'decks', 'undercover', 'feedback', 'handler', 'index'];
const imports = new Set();
const modules = files.map((name) => {
  const path = 'supabase/functions/playbox/' + name + '.ts';
  const src = readFileSync(path, 'utf8').replace(/\r/g, '');
  const mod = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true);
  const body = [];
  for (const node of mod.statements) {
    if (!ts.isImportDeclaration(node)) body.push(node.getFullText(mod));
    else if (node.moduleSpecifier.text.startsWith('npm:')) imports.add(node.getText(mod));
    else if (!files.some((f) => node.moduleSpecifier.text === './' + f + '.ts'))
      throw Error('Unknown module in ' + path);
  }
  return '// ' + path + '\n' + body.join('').trim();
});
mkdirSync('dist/playbox-edge', { recursive: true });
writeFileSync('dist/playbox-edge/index.ts', [...imports, ...modules].join('\n\n') + '\n');
