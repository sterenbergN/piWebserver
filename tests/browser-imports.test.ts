// Nothing a page runs in the browser may import server code, however far down. Types and unit tests
// don't notice when it does; only a production build fails, and that's after the commit.
import test from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const SERVER_ONLY = /^(node:.*|fs|fs\/promises|os|child_process|crypto|sharp|web-push|next\/headers)$/;

function sources(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const file = `${dir}/${e.name}`;
    if (e.isDirectory()) return sources(file);
    return /\.tsx?$/.test(e.name) && !/\.(test|d)\.tsx?$/.test(e.name) ? [file] : [];
  });
}

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? path.posix.join(path.posix.dirname(from), spec) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => /\.tsx?$/.test(f) && fs.existsSync(path.join(root, f))) ?? null;
}

/** What a file still imports once its types are gone: the compiler decides, as it does for the build. */
function importsOf(file: string): string[] {
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf-8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve },
  }).outputText;
  return ts.preProcessFile(js, true, true).importedFiles.map((i) => i.fileName);
}

test('no page or component imports server code into the browser', () => {
  const starts = [...sources('app'), ...sources('components')].filter((f) => /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|\s)*['"]use client['"]/.test(fs.readFileSync(path.join(root, f), 'utf-8')));
  assert.ok(starts.length > 100, `only ${starts.length} client files found`);
  const cameFrom = new Map<string, string | null>(starts.map((f) => [f, null]));
  const queue = [...starts];
  const wrong: string[] = [];
  for (let file = queue.pop(); file; file = queue.pop()) {
    for (const spec of importsOf(file)) {
      if (SERVER_ONLY.test(spec)) {
        const trail = [spec];
        for (let at: string | null | undefined = file; at; at = cameFrom.get(at)) trail.push(at);
        wrong.push(trail.reverse().join(' > '));
        continue;
      }
      const next = resolve(file, spec);
      if (next && !cameFrom.has(next)) { cameFrom.set(next, file); queue.push(next); }
    }
  }
  assert.deepEqual(wrong, []);
});
