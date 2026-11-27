// ICU-7: every surface this package ships shows phrases flat (`You have {count} new messages`)
// and never writes a `plural`, `select` or `selectordinal` into a phrase. The surfaces are the root
// documents, any example or demo app, and the doc comments the published types carry: the
// declarations the build emits for its entry points, emitted here in memory. The built JavaScript
// carries no comments. No network.
//
// A construct is allowed only in a passage named in EXEMPT below, which says which of the three
// roles ICU has in documentation it serves. A new ICU example fails here until someone decides it
// belongs in one of them and names it. CHANGELOG.md records what earlier releases did and is
// outside the rule; so are tests.

import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ICU_CONSTRUCT, scanSurface, type ExemptPassage } from '../test-stubs/icu-docs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The three roles ICU has in documentation, as named passages. */
const EXEMPT: readonly ExemptPassage[] = [
    {
        // Role: a counter-example, marked wrong beside the flat phrase that replaces it.
        file: 'README.md',
        role: 'counter-example',
        text: "t('{count, plural, one {# new message} other {# new messages}}', 'Inbox', { count });",
        mark: '❌',
        flatBeside: '✅',
    },
    // Role `catalog` (what the catalog returns, for code that renders a catalog string itself): no
    // passage serves it; this package renders through `t()` only.
    // Role `mig-4` (what MIG-4 converts a legacy plural file into): no passage serves it. The
    // README's legacy-keys section describes the conversion in prose, with no construct in it.
];

const TEXT = /\.(md|ts|tsx|mts|mjs|cjs|js|jsx|json|html|css)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

function walk(root: string, dir: string): string[] {
    if (!existsSync(join(root, dir))) return [];
    return readdirSync(join(root, dir)).flatMap((name) => {
        const path = dir === '' ? name : `${dir}/${name}`;
        if (SKIP_DIRS.has(name)) return [];
        return statSync(join(root, path)).isDirectory() ? walk(root, path) : TEXT.test(name) ? [path] : [];
    });
}

/** Root documents outside the rule, each for its reason. A new root document must be scanned or named here. */
const OUTSIDE = new Map<string, string>([
    ['CHANGELOG.md', 'a changelog records what earlier releases did'],
    [
        'CONFORMANCE.md',
        'the grading of this package against the spec, written for its maintainers, not shipped to developers',
    ],
]);

/** Where an example or demo app goes, wherever one is added. */
const APPS = ['example', 'examples', 'demo', 'demos'];

/** The surfaces under `root`. */
function surfacesIn(root: string): string[] {
    return [
        ...readdirSync(root).filter((n) => n.endsWith('.md') && !OUTSIDE.has(n)), // README.md, and any document added later
        ...walk(root, '_dev_').filter((p) => p.endsWith('.md')),
        ...APPS.flatMap((dir) => walk(root, dir)),
    ].map((p) => p.split(sep).join('/'));
}

/** The build's entry points (`tsup.config.ts`), whose declarations are published. */
const ENTRIES = ['src/index.ts', 'src/transform/babel.ts'];

/**
 * The declarations of every module the entry points reach, with their doc comments, by their path
 * under `dist/`: what the build bundles into the published `index.d.ts` and `babel.d.ts`.
 */
function publishedDeclarations(): Array<{ file: string; text: string }> {
    const config = ts.getParsedCommandLineOfConfigFile(
        join(ROOT, 'tsconfig.json'),
        {},
        { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
    )!;
    const options: ts.CompilerOptions = {
        ...config.options,
        noEmit: false,
        declaration: true,
        emitDeclarationOnly: true,
        declarationMap: false,
        outDir: join(ROOT, 'dist'),
    };
    const out: Array<{ file: string; text: string }> = [];
    ts.createProgram(
        ENTRIES.map((e) => join(ROOT, e)),
        options
    ).emit(undefined, (fileName, text) => out.push({ file: fileName.slice(ROOT.length).replace(/^\//, ''), text }));
    return out;
}

const rootDocs = readdirSync(ROOT).filter((n) => n.endsWith('.md'));
const SURFACES = surfacesIn(ROOT);
const DECLARATIONS = publishedDeclarations();

describe('ICU-7: documentation shows phrases flat', () => {
    it('scans the README, and every root document but the ones named outside the rule', () => {
        expect(SURFACES).toContain('README.md');
        for (const name of OUTSIDE.keys()) {
            expect(rootDocs, `${name} exists, so naming it outside the rule says something`).toContain(name);
            expect(SURFACES).not.toContain(name);
        }
    });

    it('writes no plural, select or selectordinal into a phrase, outside the named exempt passages', () => {
        const findings = [
            ...SURFACES.flatMap((file) => scanSurface(file, readFileSync(join(ROOT, file), 'utf8'), EXEMPT)),
            ...DECLARATIONS.flatMap((d) => scanSurface(d.file, d.text, EXEMPT)),
        ];
        expect(findings.map((f) => `${f.file}:${f.line} ${f.problem}`)).toEqual([]);
    });

    it('scans the published declarations of both entry points, doc comments included', () => {
        expect(DECLARATIONS.map((d) => d.file)).toEqual(
            expect.arrayContaining(['dist/index.d.ts', 'dist/hooks.d.ts', 'dist/transform/babel.d.ts'])
        );
        const hooks = DECLARATIONS.find((d) => d.file === 'dist/hooks.d.ts')!.text;
        expect(hooks).toMatch(/\/\*\*[^]*?\*\/\s*export declare function useT/);
    });

    it('fails on an ICU phrase planted in a published doc comment', () => {
        const hooks = DECLARATIONS.find((d) => d.file === 'dist/hooks.d.ts')!.text;
        const planted = hooks.replace(
            'export declare function useT',
            "/** e.g. t('{count, plural, one {# item} other {# items}}', 'Cart', { count }) */\nexport declare function useT"
        );
        expect(scanSurface('dist/hooks.d.ts', planted, EXEMPT).map((f) => f.problem)).toEqual([
            expect.stringContaining('ICU construct in a phrase'),
        ]);
    });

    it('has every exempt passage in a scanned surface', () => {
        for (const passage of EXEMPT) expect(SURFACES).toContain(passage.file);
    });

    it('scans an example or demo app wherever one is added', () => {
        const root = mkdtempSync(join(tmpdir(), 'icu7-'));
        try {
            for (const file of [
                'README.md',
                'CHANGELOG.md',
                'demo/App.tsx',
                'examples/basic/App.tsx',
                'src/hooks.ts',
            ]) {
                mkdirSync(dirname(join(root, file)), { recursive: true });
                writeFileSync(join(root, file), '');
            }
            expect(surfacesIn(root).sort()).toEqual(['README.md', 'demo/App.tsx', 'examples/basic/App.tsx']);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('ICU-7: the check fails on what it exists to catch', () => {
    const flat = ['`You have {count} new messages`', "t('You have {count} new messages', 'Inbox', { count });"].join(
        '\n'
    );

    it('passes flat phrases', () => {
        expect(scanSurface('x.md', flat, [])).toEqual([]);
    });

    it.each([
        ['a t() argument', "t('{count, plural, one {# item} other {# items}}', 'Cart', { count });"],
        ['a t() argument with no spaces', "t('{n,plural,one{# item}other{# items}}', 'Cart', { n });"],
        ['a phrase in prose', 'Write `{place, selectordinal, one {#st} two {#nd} other {#th}}` and it works.'],
        ['a select', "t('{who_gender, select, male {He} other {They}} left', 'UI', { who_gender })"],
        [
            'a component in an example',
            "<Text>{t('{count, plural, =0 {None} other {# left}}', 'Demo', { count })}</Text>",
        ],
    ])('fails on %s', (_name, text) => {
        const findings = scanSurface('example/App.tsx', text, []);
        expect(findings).toHaveLength(1);
        expect(findings[0]!.problem).toContain('ICU construct in a phrase');
    });

    // CONF-3 for this gate: an ICU phrase planted in the README, the one surface this package
    // ships, fails the check as it reads the file.
    it('an ICU phrase planted in the README fails it', () => {
        const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
        const planted = `${readme}\n\`\`\`tsx\n<Text>{t('{count, plural, =0 {No items} other {# items}}', 'Cart', { count })}</Text>\n\`\`\`\n`;
        const findings = scanSurface('README.md', planted, EXEMPT);
        expect(findings).toHaveLength(1);
        expect(findings[0]!.problem).toContain('ICU construct in a phrase');
        expect(scanSurface('README.md', readme, EXEMPT)).toEqual([]);
    });

    it('ignores the words plural and select where no argument uses them', () => {
        expect(
            scanSurface(
                'x.md',
                'A picker selects a locale; plural forms need the count and its noun in one phrase; a {select} placeholder',
                []
            )
        ).toEqual([]);
        expect(ICU_CONSTRUCT.flags).toContain('g');
    });

    const counterExample: ExemptPassage = {
        file: 'x.md',
        role: 'counter-example',
        text: "t('{count, plural, one {#} other {#}}', 'A', { count });",
        mark: '❌',
        flatBeside: '✅',
    };
    const marked = [
        "t('You have {count} new messages', 'A', { count });  // ✅",
        "t('{count, plural, one {#} other {#}}', 'A', { count });  // ❌ ICU written by hand",
    ].join('\n');

    it('allows a counter-example marked wrong beside its flat replacement', () => {
        expect(scanSurface('x.md', marked, [counterExample])).toEqual([]);
    });

    it('fails an exempt passage edited to lose its marking', () => {
        const findings = scanSurface('x.md', marked.replace('❌', ''), [counterExample]);
        expect(findings.map((f) => f.problem)).toEqual([expect.stringContaining('lost its marking')]);
    });

    it('fails a counter-example whose flat replacement is gone', () => {
        const findings = scanSurface('x.md', marked.split('\n')[1]!, [counterExample]);
        expect(findings.map((f) => f.problem)).toEqual([expect.stringContaining('no flat replacement')]);
    });

    it('fails a second copy of an exempt passage, and a construct outside it', () => {
        const twice = `${marked}\n${marked.split('\n')[1]}`;
        expect(scanSurface('x.md', twice, [counterExample]).map((f) => f.problem)).toEqual([
            expect.stringContaining('more than once'),
            expect.stringContaining('ICU construct in a phrase'),
        ]);
    });

    it('fails an exempt passage that no longer exists, so a reworded passage is decided again', () => {
        expect(scanSurface('x.md', flat, [counterExample]).map((f) => f.problem)).toEqual([
            expect.stringContaining('not found'),
        ]);
    });
});
