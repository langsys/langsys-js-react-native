#!/usr/bin/env node
/**
 * Writes `kinds.json`: the JSON report of this package's vitest over the files in `source/`, its
 * root path replaced by `/ROOT` and each failure message cut to its first line, so it holds no
 * machine's paths. `src/mutation-report.test.ts` reads it.
 *
 *   node test-stubs/vitest-reports/regenerate.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(HERE, 'source');
const tmp = mkdtempSync(join(tmpdir(), 'vitest-kinds-'));
const out = join(tmp, 'report.json');
spawnSync(
    'npx',
    [
        'vitest',
        'run',
        '--root',
        SOURCE,
        '--config',
        join(SOURCE, 'vitest.config.mjs'),
        '--reporter=json',
        `--outputFile=${out}`,
    ],
    { cwd: join(HERE, '..', '..'), stdio: 'ignore' }
);
const report = JSON.parse(readFileSync(out, 'utf8').split(SOURCE).join('/ROOT'));
rmSync(tmp, { recursive: true, force: true });
for (const file of report.testResults) {
    for (const a of file.assertionResults) a.failureMessages = a.failureMessages.map((m) => m.split('\n')[0]);
}
writeFileSync(join(HERE, 'kinds.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`kinds.json: ${report.testResults.map((f) => `${f.name.slice('/ROOT/'.length)} ${f.status}`).join(', ')}`);
