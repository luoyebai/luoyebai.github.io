import { build } from 'esbuild';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const result = await build({
  entryPoints: [path.join(root, 'src/editor.js')],
  outfile: path.resolve(root, '../../theme/admin/rich-editor.bundle.js'),
  bundle: true, format: 'iife', platform: 'browser', target: ['es2020'],
  minify: true, legalComments: 'eof', metafile: true,
  banner: { js: '/* Built from tools/editor/src; see tools/editor/THIRD_PARTY_LICENSES.txt. Do not edit this bundle. */' },
});
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = input.replaceAll('\\', '/').match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
  if (!match || packages.has(match[1])) continue;
  const dir = path.join(root, 'node_modules', match[1]);
  const info = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  let license = '';
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'license.md']) {
    try { license = await readFile(path.join(dir, name), 'utf8'); break; } catch {}
  }
  if (!license) throw new Error('License file missing for ' + match[1]);
  packages.set(match[1], `${match[1]} ${info.version}\n${info.repository?.url || info.repository || ''}\n${license.trim()}`);
}
await writeFile(path.join(root, 'THIRD_PARTY_LICENSES.txt'), [...packages].sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text).join('\n\n' + '='.repeat(78) + '\n\n') + '\n');
for (const name of ['code-block.css', 'image-node.css', 'block-controls.css']) {
  await copyFile(path.join(root, 'src', name), path.resolve(root, '../../theme/admin', name));
}
console.log('Built rich-editor.bundle.js, editor styles and collected ' + packages.size + ' dependency licenses.');
