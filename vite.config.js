import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
let sha = ''; try { sha = execSync('git rev-parse --short HEAD').toString().trim(); } catch {}
const stamp = new Date().toLocaleString('nl-BE', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// `npm run build:single` maakt één zelfstandig HTML-bestand (dubbelklikken, geen server nodig).
// replicad_single.js verwijst zelf ook naar de .wasm; die verwijzing gebruiken we niet
// (we geven de WASM zelf mee), dus halen we ze weg zodat de WASM niet dubbel ingepakt wordt.
const stripWasmRef = {
  name: 'strip-occ-wasm-ref',
  enforce: 'pre',
  transform(code, id) {
    if (id.includes('replicad_single.js')) {
      return code.replace('(new URL("replicad_single.wasm",import.meta.url)).href', '""');
    }
  },
};

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(`v${pkg.version}${sha ? ' · ' + sha : ''} · ${stamp}`) }, // relatief: werkt ook onder vervorm.github.io/malmaker/
  plugins: [stripWasmRef, svelte(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  optimizeDeps: { exclude: ['replicad-opencascadejs'] },
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 100000,
    ...(mode === 'single' ? { assetsInlineLimit: 100_000_000 } : {}),
  },
}));
