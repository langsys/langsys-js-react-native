#!/usr/bin/env node
/**
 * The mutation evidence behind CONFORMANCE.md (spec CONF-3): each mutation breaks one claim, and
 * the named tests must go red.
 *
 * Every run happens in a disposable git worktree carrying the working copy as it is, tracked and
 * untracked files alike, with this checkout's `node_modules` linked in. The working copy itself is
 * never edited. Each edit must match its target exactly once, or the run stops.
 *
 * A baseline of the same project must pass, every test in it, before any mutation counts: for
 * `unit`, a run in the worktree; for `contract`, the vitest JSON report of the clean
 * `npm run test:contract` that came before, since a contract run uses up its worlds until the
 * clone is reseeded. Every contract mutation runs on a world of its own, so one reseed after the
 * clean run serves them all.
 *
 * Usage:
 *   node _dev_/mutations.mjs unit                              every unit mutation
 *   node _dev_/mutations.mjs unit M3 M16                       only these
 *   node _dev_/mutations.mjs contract --baseline report.json   every contract mutation, on a
 *                                                              freshly reseeded clone, with the
 *                                                              env `npm run test:contract` needs
 *
 * Prints one markdown row per mutation: its id, what it breaks, the rules it targets, and the
 * tests that went red, each contract test with the assertion it failed. What kills a mutation
 * and what leaves it inconclusive is `vitest-report.mjs`'s: on the unit project any failed test,
 * on the contract project a failed assertion only, and on both a file that ran none of its tests
 * leaves it inconclusive. Exit 1 if a mutation survived or was inconclusive, or the baseline
 * failed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReport, verdict } from './vitest-report.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** `LangsysApp` replaced by an object over the core singleton, with these members its own. */
const wrapper = (members) => ({
    file: 'src/index.ts',
    find: '} = _LangsysApp;',
    replace: `} = Object.assign(Object.create(_LangsysApp), { ${members} }) as never;`,
});

const MUTATIONS = [
    {
        id: 'M1',
        what: '`LangsysApp` is a copy of the singleton’s own fields, not the singleton',
        rules: 'BIND-6',
        unit: ['src/surface.test.ts'],
        edits: [
            {
                file: 'src/index.ts',
                find: '} = _LangsysApp;',
                replace: '} = { ..._LangsysApp, init: _LangsysApp.init.bind(_LangsysApp) } as never;',
            },
        ],
    },
    {
        id: 'M2',
        what: '`useWriteEnabled` defaults `undefined` to `false`',
        rules: 'BIND-2',
        unit: ['src/hooks.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                find: '    return useSignal(writeEnabled);',
                replace: '    return useSignal(writeEnabled) ?? false;',
            },
        ],
    },
    {
        id: 'M3',
        what: '`useT` memoizes the function with `useMemo(() => t, [])`',
        rules: 'BIND-1, BIND-5',
        unit: ['src/hooks.test.ts', 'src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                find: "import { useState, useSyncExternalStore } from 'react';",
                replace: "import { useMemo, useState, useSyncExternalStore } from 'react';",
            },
            {
                file: 'src/hooks.ts',
                find: '    return useSignal(tSignal);\n}',
                replace: '    const fn = useSignal(tSignal);\n    return useMemo(() => fn, []);\n}',
            },
        ],
    },
    {
        id: 'M4',
        what: '`discovery?: boolean` added to `iLangsysInitConfig`',
        rules: 'BIND-4',
        unit: ['src/conformance-probes.test.ts'],
        tsc: true,
        edits: [
            {
                file: 'src/index.ts',
                find: '    UserLocaleStore: Signal<string>;\n}',
                replace: '    UserLocaleStore: Signal<string>;\n    discovery?: boolean;\n}',
            },
        ],
    },
    {
        id: 'M5',
        what: 'a hook calling `setTimeout` appended to `hooks.ts`',
        rules: 'BIND-3',
        unit: ['src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                append: '\nexport function useTick(): void {\n    setTimeout(() => undefined, 0);\n}\n',
            },
        ],
    },
    {
        id: 'M6',
        what: 'a hook returning `writeEnabled.get() === true` appended to `hooks.ts`',
        rules: 'BIND-2, GATE',
        unit: ['src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                append: '\nexport function useCanWrite(): boolean {\n    return writeEnabled.get() === true;\n}\n',
            },
        ],
    },
    {
        id: 'M7',
        what: '`src/teardown.ts` no longer hands its subscription to `setTeardownSignal`',
        rules: 'REG-3',
        unit: ['src/teardown.test.ts'],
        contract: ['src/rn-teardown.contract.test.ts'],
        edits: [
            {
                file: 'src/teardown.ts',
                find: 'setTeardownSignal(subscribeToAppDeparture);',
                replace: 'void setTeardownSignal;',
            },
        ],
    },
    {
        id: 'M8',
        what: 'the departure signal fires on every change that is not `active`',
        rules: 'REG-3, REG-5',
        unit: ['src/teardown.test.ts'],
        edits: [
            {
                file: 'src/teardown.ts',
                find: "if (previous === 'active' && next !== 'active') fire();",
                replace: "if (next !== 'active') fire();",
            },
        ],
    },
    {
        id: 'M9',
        what: 'a function reading `entry.template` appended to `hooks.ts`',
        rules: 'MSG',
        unit: ['src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                append: "\nexport const templateOf = (entry: ServerMessage): string => entry.template ?? '';\n",
            },
        ],
    },
    {
        id: 'M10',
        what: 'a `vi.fn()` call assertion added to `hooks.test.ts`',
        rules: 'CONF-1',
        unit: ['src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/hooks.test.ts',
                append: "\nimport { vi } from 'vitest';\nit('spies', () => {\n    const f = vi.fn();\n    f();\n    expect(f).toHaveBeenCalled();\n});\n",
            },
        ],
    },
    {
        id: 'M11',
        what: '`useServerMessage` no longer subscribes through `useT()`',
        rules: 'MSG-5',
        unit: ['src/server-messages.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                find: '    useT();\n    return renderServerMessage(entry, category);',
                replace: '    return renderServerMessage(entry, category);',
            },
        ],
    },
    {
        id: 'M12',
        what: '`useServerMessage` returns `entry.message` itself',
        rules: 'MSG-1, MSG-5, MSG-6',
        unit: ['src/server-messages.test.ts', 'src/msg6-previous-category.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                find: '    return renderServerMessage(entry, category);',
                replace: "    return entry.message ?? '';",
            },
        ],
    },
    {
        id: 'M13',
        what: '`init` drops `legacyKeys` before calling the core',
        rules: 'MIG-1, MIG-5',
        unit: ['src/surface.test.ts'],
        contract: ['src/legacy-keys.contract.test.ts'],
        edits: [wrapper('init: (c: iLangsysInitConfig) => _LangsysApp.init({ ...c, legacyKeys: undefined } as never)')],
    },
    {
        id: 'M14',
        what: '`loadSnapshot` answers `false` at the entry point, never reaching the core',
        rules: 'SNAP-2, SNAP-3',
        unit: ['src/snapshot.test.ts', 'src/surface.test.ts'],
        contract: ['src/snapshot.contract.test.ts'],
        edits: [wrapper('loadSnapshot: () => false')],
    },
    {
        id: 'M15',
        what: 'a function that `JSON.parse`s a bundle appended to `hooks.ts`',
        rules: 'SNAP',
        unit: ['src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/hooks.ts',
                append: '\nexport const catalogOf = (bundle: string): unknown => JSON.parse(bundle).catalog;\n',
            },
        ],
    },
    {
        id: 'M16',
        what: 'the transform reads a member chain as an expression it cannot name',
        rules: 'VAR-2',
        unit: ['src/transform/naming.test.ts', 'src/transform/babel.test.ts'],
        edits: [
            {
                file: 'src/transform/naming.ts',
                find: "        return segs && segs.length ? { member: segs } : { other: 'computed' };",
                replace: "        return { other: 'computed' };",
            },
        ],
    },
    {
        id: 'M17',
        what: 'the transform finds no `t` bound by `useT()`',
        rules: 'VAR-6',
        unit: ['src/transform/babel.test.ts'],
        edits: [
            {
                file: 'src/transform/babel.ts',
                find: 'if (isT(path, path.node.callee)) rewriteCall(path, state, program);',
                replace: 'if (false && isT(path, path.node.callee)) rewriteCall(path, state, program);',
            },
            {
                file: 'src/transform/babel.ts',
                find: 'if (isT(path, path.node.tag)) rewriteTag(path, state);',
                replace: 'if (false && isT(path, path.node.tag)) rewriteTag(path, state);',
            },
        ],
    },
    {
        id: 'M18',
        what: 'the transform marks each value with a VAR-3 comment pair around its placeholder',
        rules: 'VAR-3, VAR-4',
        unit: ['src/transform/babel.test.ts', 'src/conformance-probes.test.ts'],
        edits: [
            {
                file: 'src/transform/babel.ts',
                find: "(typeof p === 'string' ? p : `{${named[next++]!.name}}`)",
                replace:
                    "(typeof p === 'string' ? p : `<!--ls:${named[next]!.name}-->{${named[next++]!.name}}<!--/ls-->`)",
            },
        ],
    },
    {
        id: 'M19',
        what: 'the build runs without the transform (`RN_CONTRACT_MUTATION=no-transform`)',
        rules: 'VAR-1, VAR-6',
        contract: ['src/transform/transform.contract.test.ts'],
        env: { RN_CONTRACT_MUTATION: 'no-transform' },
        edits: [],
    },
    {
        id: 'M21',
        what: '`inCategory` is a local function returning the category, not the core’s',
        rules: 'MOVE-1, MOVE-4',
        unit: ['src/move.test.ts', 'src/surface.test.ts'],
        contract: ['src/move.contract.test.ts'],
        edits: [
            {
                file: 'src/index.ts',
                find: "export { inCategory, isCategoryRef } from 'langsys-js-typescript';",
                replace:
                    "export { isCategoryRef } from 'langsys-js-typescript';\nexport const inCategory = (category: string, _options?: unknown): string => category;",
            },
        ],
    },
    {
        id: 'M22',
        what: '`init` drops `messagesPreviousCategory` before calling the core',
        rules: 'MSG-5, MSG-6',
        unit: ['src/msg6-previous-category.test.ts'],
        edits: [
            wrapper(
                'init: (c: iLangsysInitConfig) => _LangsysApp.init({ ...c, messagesPreviousCategory: undefined } as never)'
            ),
        ],
    },
    {
        id: 'M23',
        what: '`init` drops `requireCredentials` before calling the core',
        rules: 'WIRE-4',
        unit: ['src/require-credentials.test.ts'],
        edits: [
            wrapper(
                'init: (c: iLangsysInitConfig) => _LangsysApp.init({ ...c, requireCredentials: undefined } as never)'
            ),
        ],
    },
    {
        id: 'M24',
        what: '`init` throws when the key is missing',
        rules: 'WIRE-4',
        unit: ['src/no-credentials.test.ts'],
        edits: [
            wrapper(
                "init: (c: iLangsysInitConfig) => { if (!c.key) throw new Error('no key'); return _LangsysApp.init(c); }"
            ),
        ],
    },
    {
        id: 'M25',
        what: 'an ICU phrase planted in `README.md`',
        rules: 'ICU-7',
        unit: ['src/docs-icu7.test.ts'],
        edits: [
            {
                file: 'README.md',
                append: "\n```tsx\n<Text>{t('{count, plural, =0 {No items} other {# items}}', 'Cart', { count })}</Text>\n```\n",
            },
        ],
    },
    {
        id: 'M26',
        what: '`getCountries` reads the locale data again before every call',
        rules: 'REF-1',
        contract: ['src/ref1-lists.contract.test.ts'],
        edits: [
            wrapper(
                "getCountries: async (l?: string) => { await _LangsysApp.getLocalesData(l ?? 'es-es', true); return _LangsysApp.getCountries(l); }"
            ),
        ],
    },
    {
        id: 'M27',
        what: 'the transform leaves a `` t`…` `` tag as written',
        rules: 'VAR-6',
        unit: ['src/transform/babel.test.ts'],
        edits: [
            {
                file: 'src/transform/babel.ts',
                find: 'if (isT(path, path.node.tag)) rewriteTag(path, state);',
                replace: 'if (false && isT(path, path.node.tag)) rewriteTag(path, state);',
            },
        ],
    },
    {
        id: 'M28',
        what: 'the values move into the params unheld, so they run after the category and params written before them',
        rules: 'VAR-6',
        unit: ['src/transform/babel.test.ts'],
        edits: [
            {
                file: 'src/transform/babel.ts',
                find: 'if (!ordered) return { values, assigns: [] };',
                replace: 'if (ordered || !ordered) return { values, assigns: [] };',
            },
        ],
    },
    {
        id: 'M29',
        what: 'a second argument classified when the call runs is taken as params even when it is an `inCategory()` reference',
        rules: 'VAR-6, MOVE-1',
        unit: ['src/transform/babel.test.ts'],
        edits: [
            {
                file: 'src/transform/babel.ts',
                find: "T.unaryExpression('!', T.callExpression(isRef, [a]))",
                replace: "T.unaryExpression('!', T.callExpression(isRef, [T.nullLiteral()]))",
            },
        ],
    },
];

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
const at = argv.indexOf('--baseline');
const baselineReport = at >= 0 ? argv[at + 1] : undefined;
const [project, ...only] = at >= 0 ? [...argv.slice(0, at), ...argv.slice(at + 2)] : argv;
if ((project !== 'unit' && project !== 'contract') || (project === 'contract') !== Boolean(baselineReport)) {
    console.error('usage: node _dev_/mutations.mjs unit [M…] | contract --baseline report.json [M…]');
    process.exit(2);
}
const chosen = MUTATIONS.filter((m) => m[project] && (only.length === 0 || only.includes(m.id)));
if (only.length && chosen.length !== only.length) {
    console.error(`no ${project} mutation named ${only.filter((id) => !chosen.some((m) => m.id === id)).join(', ')}`);
    process.exit(2);
}

// ---------------------------------------------------------------- the worktree
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' });
const WT = realpathSync(mkdtempSync(join(tmpdir(), 'rn-mutations-')));
git(ROOT, 'worktree', 'add', '--detach', '--quiet', WT, 'HEAD');
process.on('exit', () => {
    try {
        git(ROOT, 'worktree', 'remove', '--force', WT);
    } catch {
        rmSync(WT, { recursive: true, force: true });
    }
});

// The working copy as it is: what HEAD tracks but the working copy no longer has goes, and every
// tracked or untracked file that is not ignored is copied over.
const present = new Set(
    git(ROOT, 'ls-files', '-co', '--exclude-standard', '-z')
        .split('\0')
        .filter((f) => f && existsSync(join(ROOT, f)))
);
for (const f of git(WT, 'ls-files', '-z').split('\0').filter(Boolean))
    if (!present.has(f)) rmSync(join(WT, f), { force: true });
for (const f of present) {
    mkdirSync(dirname(join(WT, f)), { recursive: true });
    copyFileSync(join(ROOT, f), join(WT, f));
}
symlinkSync(join(ROOT, 'node_modules'), join(WT, 'node_modules'));

// ---------------------------------------------------------------- running
function vitest(files, env = {}) {
    const out = join(WT, `.vitest-${process.pid}.json`);
    rmSync(out, { force: true });
    spawnSync('npx', ['vitest', 'run', '--project', project, ...files, '--reporter=json', `--outputFile=${out}`], {
        cwd: WT,
        env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true', ...env },
        stdio: ['ignore', 'ignore', 'ignore'],
    });
    return readReport(out, WT);
}

function tsc() {
    const r = spawnSync('npx', ['tsc', '--noEmit'], { cwd: WT, encoding: 'utf8' });
    return r.status === 0
        ? []
        : (r.stdout ?? '')
              .split('\n')
              .filter((l) => /error TS\d+/.test(l))
              .map((l) => ({ file: 'tsc', test: l.trim() }));
}

/** A failure's first line as a table cell shows it: the error's name and vitest's suffix dropped. */
const shown = (reason) =>
    (reason ?? '')
        .replace(/^AssertionError: /, '')
        .replace(/ \/\/ Object\.is equality$/, '')
        .replace(/\|/g, '\\|');

/**
 * Per file, the count that went red, with the tests named when there are three or fewer, and, with
 * `reasons`, what each one failed on.
 */
function describeRed(red, reasons) {
    const byFile = new Map();
    for (const r of red) byFile.set(r.file, [...(byFile.get(r.file) ?? []), r]);
    const name = (r) => `"${r.test}"${reasons && r.reason ? ` (${shown(r.reason)})` : ''}`;
    return [...byFile]
        .map(
            ([file, tests]) =>
                `\`${file.replace(/^src\//, '')}\` ${tests.length}${tests.length <= 3 ? `: ${tests.map(name).join('; ')}` : ''}`
        )
        .join(' · ');
}

const baseline = baselineReport ? readReport(baselineReport, ROOT) : vitest([]);
const baselineTsc = tsc();
const uncovered = baselineReport
    ? [...new Set(chosen.flatMap((m) => m.contract))].filter((f) => !baseline.files.has(f))
    : [];
console.log(`worktree: ${WT} (HEAD ${git(ROOT, 'rev-parse', '--short', 'HEAD').trim()} plus the working copy)`);
console.log(
    `baseline: ${project} project${baselineReport ? ', from the clean run’s report' : ''}, ${baseline.ran} tests, ` +
        `${baseline.notPassed.length} not passed; tsc ${baselineTsc.length ? 'errors' : 'clean'}\n`
);
for (const f of uncovered) console.log(`  the baseline did not run ${f}`);
if (baseline.notPassed.length || baselineTsc.length || baseline.ran === 0 || uncovered.length) {
    for (const f of [...baseline.notPassed, ...baselineTsc]) console.log(`  ${f.file}: ${f.test}`);
    console.error('baseline is not green; no mutation counts');
    process.exit(1);
}

let survived = 0;
let inconclusive = 0;
console.log('| Mutation | Target | Went red |');
console.log('|---|---|---|');
for (const m of chosen) {
    const originals = new Map();
    for (const e of m.edits) {
        const path = join(WT, e.file);
        if (!originals.has(path)) originals.set(path, readFileSync(path, 'utf8'));
        const text = readFileSync(path, 'utf8');
        if (e.append !== undefined) {
            writeFileSync(path, text + e.append);
            continue;
        }
        const hits = text.split(e.find).length - 1;
        if (hits !== 1) {
            console.error(`${m.id}: the edit to ${e.file} matches ${hits} times, not once:\n${e.find}`);
            process.exit(2);
        }
        writeFileSync(
            path,
            text.replace(e.find, () => e.replace)
        );
    }
    const v = verdict(vitest(m[project], m.env), m.tsc ? tsc() : [], project);
    for (const [path, text] of originals) writeFileSync(path, text);
    if (v.verdict === 'survived') survived++;
    if (v.verdict === 'inconclusive') inconclusive++;
    const cell = {
        killed: () => describeRed(v.red, project === 'contract'),
        survived: () => '**none — survived**',
        inconclusive: () =>
            `**inconclusive:** ${(v.why ?? [])
                .map(
                    (w) =>
                        `\`${w.file}\`: ${w.reason ? `"${w.test}" threw ${shown(w.reason)}` : `ran none of its tests: ${w.test}`}`
                )
                .join(' · ')}`,
    }[v.verdict]();
    console.log(`| ${m.id}: ${m.what} | ${m.rules} | ${cell} |`);
}
process.exit(survived || inconclusive ? 1 : 0);
