/**
 * The placeholder transform's output (spec VAR-6), on source as a React Native app writes it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSync, transformSync, traverse, type NodePath, type types as t } from '@babel/core';
import { describe, expect, it } from 'vitest';
import langsysPlaceholders, { type LangsysTransformMetadata } from './babel.js';

function run(code: string, filename = 'App.tsx'): { code: string; meta: LangsysTransformMetadata; warnings: string[] } {
    const warnings: string[] = [];
    const out = transformSync(code, {
        filename,
        babelrc: false,
        configFile: false,
        plugins: [[langsysPlaceholders, { warn: (m: string) => warnings.push(m) }]],
        parserOpts: { plugins: ['jsx', 'typescript'] },
        generatorOpts: { compact: false },
    });
    return {
        code: out!.code!.replace(/\s+/g, ' '),
        meta: (out!.metadata as unknown as { langsys: LangsysTransformMetadata }).langsys,
        warnings,
    };
}

const IMPORT = "import { useT } from 'langsys-js-react-native';\n";

/**
 * The transformed module run as a function body, returning the function named `name`: what it
 * imports from this package is taken from `pkg`.
 */
function evaluate<F>(code: string, name: string, pkg: Record<string, unknown>): F {
    const body = code
        .replace(
            /import \{([^}]*)\} from ['"]langsys-js-react-native['"];/,
            (_m, specs: string) => `const {${specs.replace(/\bas\b/g, ':')}} = __pkg;`
        )
        .replace(/export function/g, 'function');
    return new Function('__pkg', `${body}\nreturn ${name};`)(pkg) as F;
}

describe('t() calls', () => {
    it('a template literal becomes a phrase with placeholders and params', () => {
        const { code } = run(
            IMPORT + 'function A({ items }) { const t = useT(); return t(`You have ${items.length} items`, "Cart"); }'
        );
        expect(code).toContain('t("You have {items_count} items", "Cart", { items_count: items.length })');
    });

    it('string concatenation too, with no category', () => {
        const { code } = run(
            IMPORT + "function A({ user }) { const t = useT(); return t('Hello ' + user.firstName + '!'); }"
        );
        expect(code).toContain('t("Hello {first_name}!", undefined, { first_name: user.firstName })');
    });

    it('useT() called directly is the same translation function', () => {
        const { code } = run(IMPORT + 'function A({ user }) { return useT()(`Hi ${user.name}`, "UI"); }');
        expect(code).toContain('useT()("Hi {name}", "UI", { name: user.name })');
    });

    it('in a component rendering <Text>, as an app writes it', () => {
        const { code } = run(
            IMPORT +
                "import { Text } from 'react-native';\n" +
                'export function Greeting({ user }) { const t = useT(); return <Text>{t(`Welcome back, ${user.firstName}`)}</Text>; }'
        );
        expect(code).toContain(
            '<Text>{t("Welcome back, {first_name}", undefined, { first_name: user.firstName })}</Text>'
        );
    });

    it('the same named expression twice is one placeholder and one param', () => {
        const { code } = run(
            IMPORT + 'function A({ user }) { const t = useT(); return t(`${user.name} invited ${user.name}`, "UI"); }'
        );
        expect(code).toContain('t("{name} invited {name}", "UI", { name: user.name })');
    });

    it('two calls on unnameable arguments are two placeholders and two params', () => {
        const { code } = run(
            IMPORT +
                'function A({ a, b, c, d }) { const t = useT(); return t(`${fmt(a + b)} of ${fmt(c * d)}`, "UI"); }'
        );
        expect(code).toContain('t("{value} of {value_2}", "UI", { value: fmt(a + b), value_2: fmt(c * d) })');
    });

    it('an unnameable expression repeated in a template is two placeholders too', () => {
        const { code } = run(
            IMPORT + 'function A({ a, b }) { const t = useT(); return t(`${a + b} and ${a + b}`, "UI"); }'
        );
        expect(code).toContain('t("{value} and {value_2}", "UI", { value: a + b, value_2: a + b })');
    });

    it('a category written as inCategory() (MOVE-1) stays where it is, and the params follow it', () => {
        const { code } = run(
            "import { inCategory, useT } from 'langsys-js-react-native';\n" +
                "function A({ items }) { const t = useT(); return t(`You have ${items.length} items`, inCategory('Cart', { previousCategory: 'Header' })); }"
        );
        expect(code).toContain(
            "t(\"You have {items_count} items\", inCategory('Cart', { previousCategory: 'Header' }), { items_count: items.length })"
        );
    });

    it('existing params are merged', () => {
        const { code } = run(
            IMPORT + 'function A({ n, d }) { const t = useT(); return t(`${n} due`, "UI", { when: d }); }'
        );
        expect(code).toContain('t("{n} due", "UI", { when: d, n: n })');
    });

    // The core reads params from the second argument when it is an object other than an
    // inCategory() ref, and then ignores the third: the values join the params where they are.
    it('params written second are merged there, where the core reads them', () => {
        const { code } = run(
            IMPORT +
                'function A({ items, d }) { const t = useT(); return t(`You have ${items.length} items`, { when: d }); }'
        );
        expect(code).toContain('t("You have {items_count} items", { when: d, items_count: items.length })');
        const empty = run(IMPORT + 'function A({ n }) { const t = useT(); return t(`${n} new`, {}); }');
        expect(empty.code).toContain('t("{n} new", { n: n })');
    });

    it('a name the params pass is taken, so the value gets another', () => {
        const { code } = run(
            IMPORT + 'function A({ n, c }) { const t = useT(); return t(`${n} new, {n} old`, { n: c }); }'
        );
        const m = /t\("\{(\w+)\} new, \{n\} old", \{ n: c, (\w+): n \}\)/.exec(code);
        expect(m, code).not.toBeNull();
        expect(m![1]).toBe(m![2]);
        expect(m![1]).not.toBe('n');
    });

    it('a {name} the text writes, with params the build cannot read into, is taken', () => {
        const { code } = run(
            IMPORT +
                'function A({ user, inviter }) { const t = useT(); return t(`{name} invited ${user.name}`, "C", inviter); }'
        );
        expect(code).toContain('t("{name} invited {user_name}", "C", { ...inviter, user_name: user.name })');
    });

    // The core reads `%name%` as the same placeholder as `{name}` (TOK-5).
    it('a %name% the text writes, with params the build cannot read into, is taken too', async () => {
        const { interpolate } = await import('langsys-js-typescript/pure');
        const { code } = run(
            IMPORT +
                'export function A({ user, inviter }) { const t = useT(); return t(`%name% invited ${user.name}`, "C", inviter); }'
        );
        expect(code).toContain('t("%name% invited {user_name}", "C", { ...inviter, user_name: user.name })');
        // Rendered by the core's interpolator, the developer's %name% keeps the value they passed.
        const A = evaluate<(p: { user: { name: string }; inviter: { name: string } }) => string>(code, 'A', {
            useT: () => (phrase: string, _category: unknown, params: Record<string, unknown>) =>
                interpolate(phrase, params),
        });
        expect(A({ user: { name: 'Ana' }, inviter: { name: 'Bob' } })).toBe('Bob invited Ana');
    });

    it('null second, which the core reads as params, becomes the params', () => {
        const { code } = run(IMPORT + 'function A({ n }) { const t = useT(); return t(`${n} new`, null); }');
        expect(code).toContain('t("{n} new", { n: n })');
    });

    // Neither a category nor params the build can see: the call hands the core the shape it reads
    // for the value the argument turns out to hold.
    it('a second argument the build cannot classify is classified when the call runs', async () => {
        const { inCategory, isCategoryRef } = await import('langsys-js-typescript');
        const { code } = run(
            IMPORT + 'export function A(second, n) { const t = useT(); return t(`${n} new`, second); }'
        );
        const A = evaluate<(second: unknown, n: number) => unknown[]>(code, 'A', {
            useT:
                () =>
                (...args: unknown[]) =>
                    args,
            isCategoryRef,
        });
        const ref = inCategory('Cart', { previousCategory: 'Header' });
        expect(A('Cart', 3)).toEqual(['{n} new', 'Cart', { n: 3 }]);
        expect(A(ref, 3)).toEqual(['{n} new', ref, { n: 3 }]);
        expect(A(undefined, 3)).toEqual(['{n} new', undefined, { n: 3 }]);
        expect(A({ when: 'today' }, 3)).toEqual(['{n} new', { when: 'today', n: 3 }]);
        expect(A(null, 3)).toEqual(['{n} new', { n: 3 }]);
    });

    it('the call classifies it with the core’s isCategoryRef, imported from this package', () => {
        const { code } = run(
            IMPORT + 'export function A(second, n) { const t = useT(); return t(`${n} new`, second); }'
        );
        expect(code).not.toContain('Symbol.for(');
        const local = /import \{ useT, isCategoryRef as (_\w+) \} from 'langsys-js-react-native';/.exec(code)?.[1];
        expect(local).toBeDefined();
        expect(code).toContain(`${local}(`);
    });

    // A TypeScript pass removes an import whose binding nothing references (import elision).
    it('the injected import is a referenced binding, so a later pass keeps it', () => {
        let references = -1;
        const checker = () => ({
            visitor: {
                Program: {
                    enter(p: NodePath<t.Program>) {
                        for (const stmt of p.node.body) {
                            if (stmt.type !== 'ImportDeclaration') continue;
                            for (const s of stmt.specifiers) {
                                if (
                                    s.type === 'ImportSpecifier' &&
                                    (s.imported as t.Identifier).name === 'isCategoryRef'
                                )
                                    references = p.scope.getBinding(s.local.name)?.referencePaths.length ?? 0;
                            }
                        }
                    },
                },
            },
        });
        transformSync(IMPORT + 'export function A(second, n) { const t = useT(); return t(`${n} new`, second); }', {
            filename: 'App.tsx',
            babelrc: false,
            configFile: false,
            plugins: [langsysPlaceholders, checker],
            parserOpts: { plugins: ['jsx', 'typescript'] },
        });
        expect(references).toBeGreaterThan(0);
    });

    it('the values are evaluated first, as written, then the category and the params', () => {
        const { code } = run(
            IMPORT +
                'export function A(log) { const t = useT(); return [' +
                't(`Hi ${log("value")}`, log("category"), { p: log("param") }), ' +
                't(`Hi ${log("value")}`, { p: log("param") })]; }'
        );
        const A = evaluate<(log: (s: string) => string) => unknown>(code, 'A', { useT: () => () => undefined });
        const seen: string[] = [];
        A((s) => (seen.push(s), s));
        expect(seen).toEqual(['value', 'category', 'param', 'value', 'param']);
    });

    it('an argument that has no effects keeps the call as it was written', () => {
        const { code } = run(
            "import { useT, inCategory } from 'langsys-js-react-native';\n" +
                'function A({ user, items }) { const t = useT(); return [' +
                't(`Hi ${fmt(user.name)}`, "UI", { count: items.length }), ' +
                't(`Hi ${fmt(user.name)}`, inCategory("Checkout", { previousCategory: "Header" }))]; }'
        );
        expect(code).toContain('t("Hi {name}", "UI", { count: items.length, name: fmt(user.name) })');
        expect(code).toContain(
            't("Hi {name}", inCategory("Checkout", { previousCategory: "Header" }), { name: fmt(user.name) })'
        );
    });

    // `+` adds left to right: a sum before the first string, or one in parentheses, is one value.
    it('a sum is one value, as JavaScript adds it', () => {
        const { code } = run(
            IMPORT +
                'function A({ page, a, b }) { const t = useT(); return [' +
                "t('Page ' + (page + 1)), t(a + b + ' total'), t('Total: ' + (a + b) + '!'), t(`Sum ` + a + ` and ${b}`)]; }"
        );
        expect(code).toContain('t("Page {value}", undefined, { value: page + 1 })');
        expect(code).toContain('t("{value} total", undefined, { value: a + b })');
        expect(code).toContain('t("Total: {value}!", undefined, { value: a + b })');
        expect(code).toContain('t("Sum {a} and {b}", undefined, { a: a, b: b })');
    });

    // A key built in the call (`errors.${code}`) is a key, not a sentence: legacy-key mode looks it up.
    it('a key built in the call is left as it is', () => {
        const { code, meta } = run(
            IMPORT +
                "function A({ code, field, status, kind }) { const t = useT(); return [t(`errors.${code}`), t('fields.' + field + '.label'), t(`common:${code}`), t(`status_${status}`), t('status_' + status), t(`${kind}Title`)]; }"
        );
        expect(code).toContain('t(`errors.${code}`)');
        expect(code).toContain("t('fields.' + field + '.label')");
        expect(code).toContain('t(`common:${code}`)');
        expect(code).toContain('t(`status_${status}`)');
        expect(code).toContain("t('status_' + status)");
        expect(code).toContain('t(`${kind}Title`)');
        expect(meta.rewritten).toBe(0);
    });

    it('a plain phrase is untouched', () => {
        const { code, meta } = run(
            IMPORT + "function A() { const t = useT(); return t('Hello {name}', 'UI', { name: 'x' }); }"
        );
        expect(code).toContain("t('Hello {name}', 'UI', { name: 'x' })");
        expect(meta.rewritten).toBe(0);
    });
});

describe('only the t a useT() call bound, from this package', () => {
    it('a function not from useT() is untouched', () => {
        const { code } = run(IMPORT + 'function A({ n }) { const t = (s) => s; return t(`x ${n}`); }');
        expect(code).toContain('t(`x ${n}`)');
    });

    // Only the `t` a `useT()` call bound is rewritten, wherever another binding of that name stands.
    it('another function named t in a file that calls useT() is untouched', () => {
        const { code } = run(
            IMPORT +
                'function A({ n }) { const t = useT(); return t(`Hi ${n}`); }\n' +
                "function B({ t, name }) { return t('Hello ' + name); }\n" +
                'function C({ rows }) { return rows.map((t) => t(`row ${t.id}`)); }'
        );
        expect(code).toContain('t("Hi {n}", undefined, { n: n })');
        expect(code).toContain("return t('Hello ' + name);");
        expect(code).toContain('rows.map(t => t(`row ${t.id}`))');
    });

    it('a useT imported from another package, or a local useT, is not this package’s', () => {
        const other = run(
            "import { useT } from 'langsys-js-react';\nfunction A({ n }) { const t = useT(); return t(`Hi ${n}`); }"
        );
        expect(other.code).toContain('t(`Hi ${n}`)');
        expect(other.meta.rewritten).toBe(0);
        const local = run(
            'function useT() { return (s) => s; }\nfunction A({ n }) { const t = useT(); return t(`Hi ${n}`); }'
        );
        expect(local.meta.rewritten).toBe(0);
        // Control: the same source importing useT from this package is rewritten.
        expect(run(IMPORT + 'function A({ n }) { const t = useT(); return t(`Hi ${n}`); }').meta.rewritten).toBe(1);
    });

    it('useT imported under another name is followed', () => {
        const { code } = run(
            "import { useT as useTranslate } from 'langsys-js-react-native';\nfunction A({ n }) { const tr = useTranslate(); return tr(`Hi ${n}`); }"
        );
        expect(code).toContain('tr("Hi {n}", undefined, { n: n })');
    });

    // Presets in the same Babel pass (the React Native preset's parameter and destructuring
    // transforms) crawl scopes again, which replaces their binding objects.
    it('still matched in a Babel pass whose other plugins crawl scopes again', () => {
        const crawler = () => ({
            visitor: {
                Program: { enter: (p: NodePath) => p.scope.crawl() },
                Function: (p: NodePath) => p.scope.crawl(),
            },
        });
        const out = transformSync(
            IMPORT + 'function A({ items }) { const t = useT(); return t(`You have ${items.length} items`); }',
            {
                filename: 'App.tsx',
                babelrc: false,
                configFile: false,
                plugins: [langsysPlaceholders, crawler],
                parserOpts: { plugins: ['jsx', 'typescript'] },
            }
        )!;
        expect(out.code).toContain('t("You have {items_count} items", undefined, {');
    });

    // React Compiler, which babel-preset-expo can turn on, runs after an app's own plugins and
    // replaces each component with code it generates. The stand-in: each function declaration
    // replaced by a deep copy of itself, as the pass begins.
    it('still rewritten when a later plugin in the pass rebuilds the components', () => {
        const rebuild = ({ types: T }: { types: typeof t }) => ({
            visitor: {
                Program: {
                    enter(p: NodePath<t.Program>) {
                        const copies = new WeakSet<t.Node>();
                        p.traverse({
                            FunctionDeclaration(f) {
                                if (copies.has(f.node)) return;
                                const copy = T.cloneNode(f.node, true);
                                copies.add(copy);
                                f.replaceWith(copy);
                            },
                        });
                    },
                },
            },
        });
        const out = transformSync(
            IMPORT + 'function A({ user }) { const t = useT(); return t(`Welcome back, ${user.firstName}`); }',
            {
                filename: 'App.tsx',
                babelrc: false,
                configFile: false,
                plugins: [langsysPlaceholders, rebuild],
                parserOpts: { plugins: ['jsx', 'typescript'] },
            }
        )!;
        expect(out.code).toContain('t("Welcome back, {first_name}", undefined, {');
        expect((out.metadata as unknown as { langsys: LangsysTransformMetadata }).langsys.rewritten).toBe(1);
    });
});

describe('the tagged form, t`…`', () => {
    // The core names a tagged value by its object's one key (`${{ name }}`), and renders a tag
    // holding any other value as written, registering nothing (VAR-7). The transform names each
    // such value per VAR-2, as it does in a call.
    it('each value becomes a one-key object, named as the call form names it', () => {
        const { code, meta } = run(
            IMPORT + 'function A({ user }) { const t = useT(); return t`Welcome back, ${user.firstName}`; }'
        );
        expect(code).toContain('t`Welcome back, ${{ first_name: user.firstName }}`');
        expect(meta.rewritten).toBe(1);
    });

    it('a value written as a one-key object keeps its name, and the others avoid it', () => {
        const { code } = run(
            IMPORT + 'function A({ name, user }) { const t = useT(); return t`${{ name }} invited ${user.name}`; }'
        );
        expect(code).toContain('t`${{ name }} invited ${{ user_name: user.name }}`');
    });

    it('a tag whose every value is a one-key object is left as written', () => {
        const { code, meta } = run(IMPORT + 'function A({ name }) { const t = useT(); return t`Hello ${{ name }}`; }');
        expect(code).toContain('t`Hello ${{ name }}`');
        expect(meta.rewritten).toBe(0);
    });

    it('a one-key object kept in a variable is a value like any other, named by its expression', () => {
        const { code, meta } = run(
            IMPORT +
                'function A({ name }) { const t = useT(); const greeting = { name }; return t`Hello ${greeting}`; }'
        );
        expect(code).toContain('t`Hello ${{ greeting: greeting }}`');
        expect(meta.rewritten).toBe(1);
    });

    it('useT() used as the tag directly, too', () => {
        const { code } = run(IMPORT + 'function A({ user }) { return useT()`Hi ${user.name}`; }');
        expect(code).toContain('useT()`Hi ${{ name: user.name }}`');
    });

    it('a tag that is not a t from useT() is untouched', () => {
        const { code, meta } = run(IMPORT + 'function A({ n }) { const t = (s) => s; return t`x ${n}`; }');
        expect(code).toContain('t`x ${n}`');
        expect(meta.rewritten).toBe(0);
    });

    // A tag the core cannot name is rendered as written and never looked up, so only a named one
    // reaches its catalogued translation.
    it('through the core, the rewritten tag is looked up as its placeholder phrase', async () => {
        const { LangsysApp } = await import('langsys-js-typescript');
        LangsysApp.seedCatalog(
            { __uncategorized__: { 'Welcome back, {first_name}': 'Bienvenida, {first_name}' } } as never,
            'es-es'
        );
        const source = 'export function A(user) { const t = useT(); return t`Welcome back, ${user.firstName}`; }';
        const pkg = { useT: () => LangsysApp.t };
        const A = evaluate<(u: { firstName: string }) => string>(run(IMPORT + source).code, 'A', pkg);
        expect(A({ firstName: 'Carla' })).toBe('Bienvenida, Carla');
        // Control: the same tag as written renders its text, untranslated.
        const asWritten = evaluate<(u: { firstName: string }) => string>(IMPORT + source, 'A', pkg);
        expect(asWritten({ firstName: 'Carla' })).toBe('Welcome back, Carla');
    });
});

describe('build warnings', () => {
    it('an expression no name can be derived from is named value, and the build warns, naming the file, line and source', () => {
        const { code, meta, warnings } = run(
            IMPORT + 'function A({ a, b }) {\n  const t = useT();\n  return t(`Total: ${a + b}`);\n}',
            'src/Cart.tsx'
        );
        expect(code).toContain('t("Total: {value}", undefined, { value: a + b })');
        expect(meta.warnings).toEqual([{ line: 4, column: 21, source: 'a + b', name: 'value' }]);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('src/Cart.tsx:4:22');
        expect(warnings[0]).toContain('`a + b`');
        expect(warnings[0]).toContain('{value}');
    });

    // The core names an identifier or member by its snake_case segment, and a segment with no
    // letters in it (`_`, `$`, `$1`) has none: the value is numbered `value`, so the build warns.
    it('an identifier or member the core finds no name in warns too', () => {
        const { code, warnings } = run(
            IMPORT +
                'function A({ _, $, $1 }) { const t = useT(); return [t(`Total ${_} items`), t(`Total ${$1} items`), t(`Total ${$.length} items`)]; }'
        );
        expect(code).toContain('t("Total {value} items", undefined, { value: _ })');
        expect(code).toContain('t("Total {value} items", undefined, { value: $.length })');
        expect(warnings).toHaveLength(3);
        // Control: an identifier named `value` is named by itself, and is no warning.
        expect(
            run(IMPORT + 'function A({ value }) { const t = useT(); return t(`Total ${value} items`); }').warnings
        ).toEqual([]);
    });

    it('a nameable expression gives no warning', () => {
        const { warnings, meta } = run(
            IMPORT + 'function A({ user }) { const t = useT(); return t(`Hi ${user.name}`); }'
        );
        expect(meta.rewritten).toBe(1);
        expect(warnings).toEqual([]);
    });

    it('without a warn option the warning goes to console.warn', () => {
        const seen: unknown[] = [];
        const real = console.warn;
        console.warn = (...args: unknown[]) => void seen.push(args.join(' '));
        try {
            transformSync(IMPORT + 'function A({ a, b }) { const t = useT(); return t(`Total: ${a + b}`); }', {
                filename: 'App.tsx',
                babelrc: false,
                configFile: false,
                plugins: [langsysPlaceholders],
                parserOpts: { plugins: ['jsx', 'typescript'] },
            });
        } finally {
            console.warn = real;
        }
        expect(seen).toHaveLength(1);
        expect(String(seen[0])).toContain('no placeholder name can be derived from `a + b`');
    });
});

describe('every shared naming vector, through the transform', () => {
    // Explicit names reach the transform as params keys, covered above; the rest are written as an
    // app writes them, each expression in turn, and the placeholders come out as the vector names
    // them, with one param per distinct name.
    type Case = { id: string; expressions: Array<{ source: string; explicit?: string }>; names: string[] };
    const vectors = JSON.parse(readFileSync(resolve(__dirname, '../../vectors/var-naming-vectors.json'), 'utf8')) as {
        cases: Case[];
    };
    const cases = vectors.cases.filter((c) => c.expressions.every((e) => !e.explicit));

    /** The keys of the object literal passed as params, in order. */
    function paramKeys(code: string): string[] {
        const ast = parseSync(code, {
            filename: 'out.tsx',
            babelrc: false,
            configFile: false,
            parserOpts: { plugins: ['jsx', 'typescript'] },
        })!;
        let keys: string[] = [];
        traverse(ast, {
            CallExpression(path) {
                if (path.node.callee.type === 'Identifier' && path.node.callee.name === 't') {
                    keys = (path.node.arguments[2] as t.ObjectExpression).properties.map(
                        (p) => ((p as t.ObjectProperty).key as t.Identifier).name
                    );
                }
            },
        });
        return keys;
    }

    it('covers the cases', () => {
        expect(cases.length).toBeGreaterThan(25);
    });

    it.each(cases.map((c) => [c.id, c] as const))('%s, in a t() template', (_id, c) => {
        // Text around the values, so the call reads as a sentence and not as a key built in the call.
        const { code } = run(
            IMPORT +
                `function A(p) { const t = useT(); return t(\`Values: ${c.expressions.map((e) => `\${${e.source}}`).join(' | ')}\`, "UI"); }`
        );
        expect(code).toContain(`t(${JSON.stringify(`Values: ${c.names.map((n) => `{${n}}`).join(' | ')}`)}, "UI"`);
        expect(paramKeys(code)).toEqual([...new Set(c.names)]);
        expect(code).not.toMatch(MARKER);
    });
});

/** Either form of a VAR-3 marker, a comment pair or the span attribute, in output text or JSX. */
const MARKER = /<!--\/?ls[:-]|data-ls-param|\{\s*comment:\s*['"]\/?ls/;

describe('VAR-3, VAR-4 — the transform marks no value: every value becomes a param', () => {
    it('firing control: the marker pattern sees both forms and the tree form', () => {
        expect('Hello <!--ls:name-->Ana<!--/ls-->').toMatch(MARKER);
        expect('<span data-ls-param="name">Ana</span>').toMatch(MARKER);
        expect("[{ comment: 'ls:name' }, 'Ana', { comment: '/ls' }]").toMatch(MARKER);
    });

    it('a component interpolating a value in <Text> and in t() builds with no marker', () => {
        const { code } = run(
            IMPORT +
                'function A({ user, items }) { const t = useT(); return <Text>{t(`Hi ${user.name}, ${items.length} items`, "UI")} {user.name}</Text>; }'
        );
        expect(code).toContain('"Hi {name}, {items_count} items"');
        expect(code).not.toMatch(MARKER);
    });
});
