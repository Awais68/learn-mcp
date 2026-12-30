import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { names, output, hash } from './widget-artifacts.mjs';
function cleanBuild() {
  rmSync(output, { recursive: true, force: true });
  execFileSync(process.execPath, ['scripts/build-widgets.mjs'], { stdio: 'inherit' });
  return Object.fromEntries([...names.flatMap(name => [`${name}/index.html`, `${name}.ts`]), 'manifest.json'].map(path => [path, hash(readFileSync(`${output}/${path}`))]));
}
const first = cleanBuild();
const second = cleanBuild();
for (const path of Object.keys(first)) {
  if (first[path] !== second[path]) throw Error(`Non-deterministic output: ${path}`);
  console.log(`IDENTICAL ${path} ${second[path]}`);
}
