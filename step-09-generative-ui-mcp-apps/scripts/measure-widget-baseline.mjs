import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
const root = new URL('../widgets/.baseline/', import.meta.url).pathname;
try {
  await mkdir(root, { recursive: true });
  await writeFile(root + 'index.html', '<!doctype html><html><head><meta charset="utf-8"><title>Baseline</title></head><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>');
  await writeFile(root + 'main.tsx', 'import {createRoot} from "react-dom/client"; createRoot(document.getElementById("root")!).render(<h1>Synthetic baseline</h1>);');
  await build({ configFile: false, root, plugins: [react(), viteSingleFile()], build: { outDir: 'dist', minify: true } });
  const html = await readFile(root + 'dist/index.html');
  console.log(JSON.stringify({ baselineRawBytes: html.length, baselineGzipBytes: gzipSync(html).length }));
} finally { await rm(root, { recursive: true, force: true }); }
