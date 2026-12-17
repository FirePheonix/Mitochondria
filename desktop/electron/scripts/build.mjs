import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: true, external: ['electron'], logLevel: 'info' };
await build({ ...common, entryPoints: ['src/main.ts'], outfile: 'out/main.js', format: 'cjs' });
await build({ ...common, entryPoints: ['src/preload.ts'], outfile: 'out/preload.js', format: 'cjs' });
