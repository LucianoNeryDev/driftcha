import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// The script-tag build: one classic script plus the stylesheet, next to the demo in
// dist/, so the standalone server and GitHub Pages serve it as lib/driftcha.js.
export default defineConfig({
  publicDir: false,
  plugins: [
    {
      name: 'driftcha-stylesheet',
      closeBundle: () => copyFileSync('src/driftcha.css', 'dist/lib/driftcha.css')
    }
  ],
  build: {
    target: 'es2022',
    outDir: 'dist/lib',
    lib: {
      entry: 'src/standalone.js',
      formats: ['iife'],
      name: 'Driftcha',
      fileName: () => 'driftcha.js'
    }
  }
});
