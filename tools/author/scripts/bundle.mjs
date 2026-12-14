import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const authorRoot = path.resolve(__dirname, '..');

const requireFromHere = createRequire(import.meta.url);
const tsxEntry = requireFromHere.resolve('tsx', { paths: [authorRoot] });
const requireFromTsx = createRequire(tsxEntry);
const esbuild = requireFromTsx('esbuild');

await esbuild.build({
  entryPoints: [path.join(authorRoot, 'src', 'cli.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(authorRoot, 'dist', 'cli.bundle.mjs'),
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'info',
});
