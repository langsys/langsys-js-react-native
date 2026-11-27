/**
 * langsys-js-react-native/babel — the placeholder transform (spec VAR-6), as a Babel plugin.
 *
 * Enabled with one line in the app's Babel config, which Metro and Expo both read:
 *
 *   // babel.config.js
 *   module.exports = { presets: ['module:@react-native/babel-preset'], plugins: ['langsys-js-react-native/babel'] };
 *
 * A value interpolated into a `t()` text becomes a named placeholder, and the value travels as its
 * param, so one sentence registers once however many users it is shown to (VAR-1):
 *
 *   t(`Welcome back, ${user.firstName}`)
 *     → t('Welcome back, {first_name}', undefined, { first_name: user.firstName })
 *
 *   t('You have ' + items.length + ' items', 'Cart')
 *     → t('You have {items_count} items', 'Cart', { items_count: items.length })
 *
 *   t`Welcome back, ${user.firstName}`
 *     → t`Welcome back, ${{ first_name: user.firstName }}`
 *
 * The tagged form is the core's: it names a value written as a one-key object by its key, and
 * renders a tag holding any other value as written, registering nothing (VAR-7). The transform
 * writes each such value as a one-key object with its derived name, and leaves a tag whose every
 * value is already one alone.
 *
 * Only a `t` that a `useT()` call bound is rewritten (`const t = useT()`, or `useT()` called or
 * used as the tag directly), with `useT` imported from `langsys-js-react-native`; another function
 * named `t` is left alone, and a file that does not import `useT` from the package is not touched.
 * Each call is matched by its declarations, and every call is rewritten as the pass begins, before
 * a plugin later in the pass (React Compiler, which `babel-preset-expo` can turn on) rebuilds the
 * components.
 *
 * Names follow VAR-2 and are the core's (`./naming`). The text is a template literal with values,
 * or a `+` chain holding a string, joined as JavaScript joins it: a sum before the first string, or
 * in parentheses, is one value. A key built in the call is left as it is, since legacy-key mode
 * looks it up as built: a text whose written parts hold only a key's characters (letters, digits,
 * `_`, `.`, `:` and `-`), such as `errors.${code}` or `status_${status}`. A name the developer
 * wrote is never given to a value: a key of a params object written out in the call, or a `{name}`
 * or `%name%` (TOK-5) in the text when the call's params come from a variable or a spread.
 *
 * The values join the params wherever `t()` reads them: `t(text, category, params)`, or
 * `t(text, params)`. A second argument the build cannot classify is classified when the call runs,
 * by the core's `isCategoryRef`, which the transform imports from the package. The values are
 * evaluated first, as they were written, then the category and the params.
 *
 * React Native has no `<Translate>` or `<Phrase>`, so `t()` text is the only translated text an app
 * writes, and no value is ever marked (VAR-3): every value becomes a param.
 *
 * An expression no name can be derived from is named `value`, `value_2`, …; the build warns about
 * each one on the console, which Metro prints, and records it in `file.metadata.langsys.warnings`.
 */
import type { NodePath, PluginObj, PluginPass, types as t } from '@babel/core';
import { nameAll, type Named } from './naming.js';

const SOURCE = 'langsys-js-react-native';
const HOOK = 'useT';
const REF_CHECK = 'isCategoryRef';
/** A placeholder as a `t()` text writes it: `{name}`, or an ICU argument `{name, plural, …}`. */
const BRACED = /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,}]/g;
/** `%name%`, which the core reads as the same placeholder as `{name}` (TOK-5). */
const PERCENT = /%([A-Za-z_][A-Za-z0-9_]*)%/g;
/** A key's characters: a text made only of these around its values is a key built in the call. */
const KEY_TEXT = /^[A-Za-z0-9_.:-]*$/;
/** Expressions that can do something when evaluated, so their order against each other matters. */
const EFFECTS = new Set([
    'CallExpression',
    'OptionalCallExpression',
    'NewExpression',
    'AssignmentExpression',
    'UpdateExpression',
    'AwaitExpression',
    'YieldExpression',
    'TaggedTemplateExpression',
]);

export interface LangsysTransformMetadata {
    /** One entry per unnameable expression: where it is, and the name it was given. */
    warnings: Array<{ line: number | null; column: number | null; source: string; name: string }>;
    /** How many `t()` calls were rewritten. */
    rewritten: number;
}

export interface LangsysTransformOptions {
    /** Where the build warnings go; `console.warn` unless given. */
    warn?: (message: string) => void;
}

interface State extends PluginPass {
    opts: LangsysTransformOptions;
    meta: LangsysTransformMetadata;
    /** The local name `isCategoryRef` is imported under, once a call needs it. */
    refCheck: t.Identifier | null;
}

type Babel = { types: typeof t };

export default function langsysPlaceholders({ types: T }: Babel): PluginObj<State> {
    const sourceOf = (state: State, node: t.Node) => state.file.code.slice(node.start ?? 0, node.end ?? 0);

    const warn = (state: State, n: Named) => {
        if (!n.unnameable) return;
        const loc = n.expression.loc?.start;
        state.meta.warnings.push({
            line: loc?.line ?? null,
            column: loc?.column ?? null,
            source: n.source,
            name: n.name,
        });
    };

    /** Whether `name`, where `path` uses it, is `exported` imported from this package. */
    const isPackageExport = (path: NodePath, name: string, exported: string): boolean => {
        const b = path.scope.getBinding(name);
        if (!b || b.kind !== 'module' || !b.path.isImportSpecifier()) return false;
        const spec = b.path.node;
        const imported = spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value;
        const decl = b.path.parentPath?.node;
        return imported === exported && decl?.type === 'ImportDeclaration' && decl.source.value === SOURCE;
    };

    /** Whether a callee or tag is a translation function `useT()` returned. */
    const isT = (path: NodePath, callee: t.Node): boolean => {
        if (callee.type === 'CallExpression')
            return callee.callee.type === 'Identifier' && isPackageExport(path, callee.callee.name, HOOK);
        if (callee.type !== 'Identifier') return false;
        const b = path.scope.getBinding(callee.name);
        if (!b || !b.path.isVariableDeclarator()) return false;
        const { id, init } = b.path.node;
        return (
            id.type === 'Identifier' &&
            init?.type === 'CallExpression' &&
            init.callee.type === 'Identifier' &&
            isPackageExport(b.path, init.callee.name, HOOK)
        );
    };

    /** Whether evaluating `node` can do something; the core's `inCategory()` only builds a reference. */
    const mayHaveEffects = (path: NodePath, node: t.Node | null | undefined): boolean => {
        if (!node) return false;
        let found = false;
        T.traverseFast(node, (n) => {
            if (found) return;
            if (n.type === 'UnaryExpression' && n.operator === 'delete') found = true;
            else if (EFFECTS.has(n.type)) {
                const callee = n.type === 'CallExpression' && n.callee.type === 'Identifier' ? n.callee.name : null;
                if (!callee || !isPackageExport(path, callee, 'inCategory')) found = true;
            }
        });
        return found;
    };

    /** Names the developer already wrote: as `{name}` or `%name%` in the text, or as keys of a params literal. */
    const explicitNames = (texts: string[], params: t.Expression | null): Set<string> => {
        const out = new Set<string>();
        for (const s of texts) {
            for (const m of s.matchAll(BRACED)) out.add(m[1]!);
            for (const m of s.matchAll(PERCENT)) out.add(m[1]!);
        }
        if (params && params.type === 'ObjectExpression') {
            for (const p of params.properties) {
                if (p.type === 'ObjectProperty' && !p.computed) {
                    if (p.key.type === 'Identifier') out.add(p.key.name);
                    else if (p.key.type === 'StringLiteral') out.add(p.key.value);
                }
            }
        }
        return out;
    };

    /** One entry per placeholder: the same named expression written twice is one param. */
    const placeholders = (named: Named[]): Named[] => {
        const seen = new Set<string>();
        return named.filter((n) => !seen.has(n.name) && seen.add(n.name));
    };

    const mergeParams = (existing: t.Expression | null, named: Named[]): t.Expression => {
        const props = named.map((n) => T.objectProperty(T.identifier(n.name), n.expression));
        if (!existing) return T.objectExpression(props);
        if (existing.type === 'ObjectExpression') return T.objectExpression([...existing.properties, ...props]);
        return T.objectExpression([T.spreadElement(existing), ...props]);
    };

    /**
     * The pieces of a template literal, or of a `+` chain holding at least one string, in order, as
     * JavaScript joins them: `+` adds left to right, so what stands before the first string adds as
     * it would (`a + b + ' total'`) and a sum in parentheses is its own operand; both are one value.
     */
    function pieces(node: t.Node): Array<string | t.Expression> | null {
        if (node.type === 'TemplateLiteral') {
            const out: Array<string | t.Expression> = [];
            node.quasis.forEach((q, i) => {
                if (q.value.cooked) out.push(q.value.cooked);
                if (i < node.expressions.length) out.push(node.expressions[i] as t.Expression);
            });
            return node.expressions.length ? out : null;
        }
        if (node.type !== 'BinaryExpression' || node.operator !== '+') return null;
        // The left spine, outermost first: each `+` adds its right operand to everything on its left.
        const spine: t.BinaryExpression[] = [];
        for (let n: t.Node = node; n.type === 'BinaryExpression' && n.operator === '+'; n = n.left) spine.push(n);
        const operands = [spine[spine.length - 1]!.left, ...spine.map((s) => s.right).reverse()] as t.Expression[];
        const first = operands.findIndex((o) => o.type === 'StringLiteral' || o.type === 'TemplateLiteral');
        if (first < 0) return null;
        const flat: Array<string | t.Expression> = [];
        if (first === 1) flat.push(operands[0]!);
        else if (first > 1) flat.push(spine[spine.length - (first - 1)]!);
        for (const o of operands.slice(first)) {
            if (o.type === 'StringLiteral') flat.push(o.value);
            else if (o.type === 'TemplateLiteral') flat.push(...(pieces(o) ?? [o.quasis[0]!.value.cooked ?? '']));
            else flat.push(o);
        }
        return flat.some((p) => typeof p !== 'string') ? flat : null;
    }

    /** A key built in the call (`errors.${code}`, `status_${status}`, `'common:' + id`): its text holds only a key's characters. */
    const isKeyShaped = (parts: Array<string | t.Expression>): boolean =>
        parts.every((p) => typeof p !== 'string' || KEY_TEXT.test(p));

    /**
     * What the core reads `t()`'s second argument as (MOVE-1's position rule): a category when it
     * is a string, `undefined` or an `inCategory()` ref, and params when it is any other object,
     * `null` included, in which case the third is ignored. `unknown` when the build cannot tell
     * (a variable, a member, a call), unless a third argument stands, which only a category before
     * it makes sense of.
     */
    const secondArgument = (
        second: t.Node | undefined,
        third: t.Node | undefined
    ): 'category' | 'params' | 'unknown' => {
        if (!second) return 'category';
        if (second.type === 'ObjectExpression' || second.type === 'NullLiteral') return 'params';
        if (second.type === 'StringLiteral' || second.type === 'TemplateLiteral') return 'category';
        if (second.type === 'Identifier' && second.name === 'undefined') return 'category';
        if (
            second.type === 'CallExpression' &&
            second.callee.type === 'Identifier' &&
            second.callee.name === 'inCategory'
        )
            return 'category';
        return third ? 'category' : 'unknown';
    };

    /** The local name of `isCategoryRef`, imported beside `useT` the first time a call needs it. */
    const refCheckFor = (state: State, program: NodePath<t.Program>): t.Identifier => {
        if (!state.refCheck) {
            const decl = program.node.body.find(
                (s): s is t.ImportDeclaration =>
                    s.type === 'ImportDeclaration' &&
                    s.source.value === SOURCE &&
                    s.importKind !== 'type' &&
                    s.specifiers.some(
                        (x) =>
                            x.type === 'ImportSpecifier' &&
                            (x.imported.type === 'Identifier' ? x.imported.name : x.imported.value) === HOOK
                    )
            )!;
            const local = program.scope.generateUidIdentifier(REF_CHECK);
            decl.specifiers.push(T.importSpecifier(local, T.identifier(REF_CHECK)));
            state.refCheck = local;
        }
        return T.cloneNode(state.refCheck);
    };

    /**
     * `...((p, a) => …)(params, second)`: hands the core `[a, p]` when `a` is a category and
     * `[{ ...a, ...p }]` when the core would read `a` as params: an object, `null` included, that
     * the core's `isCategoryRef` does not claim. The values are evaluated before the argument, as
     * they were written.
     */
    const decidedAtRuntime = (params: t.Expression, second: t.Expression, isRef: t.Identifier): t.SpreadElement => {
        const a = T.identifier('a');
        const p = T.identifier('p');
        const isParams = T.logicalExpression(
            '&&',
            T.binaryExpression('===', T.unaryExpression('typeof', a), T.stringLiteral('object')),
            T.unaryExpression('!', T.callExpression(isRef, [a]))
        );
        const pick = T.arrowFunctionExpression(
            [p, a],
            T.conditionalExpression(
                isParams,
                T.arrayExpression([T.objectExpression([T.spreadElement(a), T.spreadElement(p)])]),
                T.arrayExpression([a, p])
            )
        );
        return T.spreadElement(T.callExpression(pick, [params, second]));
    };

    /**
     * The values, held in variables assigned before `before` is evaluated when both can do
     * something, so they still run first, as written; otherwise the values as they are.
     */
    function inWrittenOrder(
        path: NodePath,
        values: Named[],
        before: Array<t.Node | null | undefined>
    ): { values: Named[]; assigns: t.Expression[] } {
        const ordered =
            values.some((n) => mayHaveEffects(path, n.expression)) && before.some((n) => mayHaveEffects(path, n));
        if (!ordered) return { values, assigns: [] };
        const scope = path.scope.getFunctionParent() ?? path.scope.getProgramParent();
        const assigns: t.Expression[] = [];
        const held = values.map((n) => {
            const id = scope.generateUidIdentifier(n.name);
            scope.push({ id });
            assigns.push(T.assignmentExpression('=', T.cloneNode(id), n.expression));
            return { ...n, expression: id };
        });
        return { values: held, assigns };
    }

    function rewriteCall(path: NodePath<t.CallExpression>, state: State, program: NodePath<t.Program>) {
        const [phrase, second, third] = path.node.arguments;
        if (!phrase || phrase.type === 'SpreadElement' || phrase.type === 'ArgumentPlaceholder') return;
        const parts = pieces(phrase);
        // A key is looked up as it is built (legacy-key mode), not a sentence with a value in it.
        if (!parts || isKeyShaped(parts)) return;
        if (second?.type === 'SpreadElement' || second?.type === 'ArgumentPlaceholder') return;
        if (third?.type === 'SpreadElement' || third?.type === 'ArgumentPlaceholder') return;

        const values = parts
            .filter((p): p is t.Expression => typeof p !== 'string')
            .map((e) => ({ source: sourceOf(state, e), expression: e }));
        const kind = secondArgument(second, third);
        // Where the core reads the params from; for `unknown`, the argument that may hold them.
        const paramsExpr =
            kind === 'category'
                ? ((third as t.Expression | undefined) ?? null)
                : second!.type === 'NullLiteral'
                  ? null
                  : (second as t.Expression);
        // A `{name}` the text writes is the developer's when the call passes params that can fill it.
        // A params literal names each key it passes (taken below), so only params the build cannot
        // read into (a variable, a spread, a computed key) may hold any name; otherwise a written
        // `{name}` can only be the value's own (an ICU argument on it, `{count, plural, …}`).
        const unread =
            !!paramsExpr &&
            (paramsExpr.type !== 'ObjectExpression' ||
                paramsExpr.properties.some((p) => p.type !== 'ObjectProperty' || p.computed));
        const written = unread ? parts.filter((p): p is string => typeof p === 'string') : [];
        const named = nameAll(values, explicitNames(written, paramsExpr));
        let next = 0;
        const text = parts.map((p) => (typeof p === 'string' ? p : `{${named[next++]!.name}}`)).join('');
        const unique = placeholders(named);
        unique.forEach((n) => warn(state, n));

        const rest = path.node.arguments.slice(kind === 'category' ? 3 : 2);
        if (kind === 'unknown') {
            // The values are the call's first argument here, so they already run first.
            const isRef = refCheckFor(state, program);
            path.node.arguments = [
                T.stringLiteral(text),
                decidedAtRuntime(mergeParams(null, unique), second as t.Expression, isRef),
                ...rest,
            ];
        } else {
            const before = kind === 'category' ? [second, third] : [paramsExpr];
            const { values: held, assigns } = inWrittenOrder(path, unique, before);
            const first = (e: t.Expression) => (assigns.length ? T.sequenceExpression([...assigns, e]) : e);
            path.node.arguments = [
                T.stringLiteral(text),
                ...(kind === 'category'
                    ? [
                          first((second as t.Expression | undefined) ?? T.identifier('undefined')),
                          mergeParams(paramsExpr, held),
                      ]
                    : [first(mergeParams(paramsExpr, held))]),
                ...rest,
            ];
        }
        state.meta.rewritten++;
    }

    /** The key of a one-key object literal, which names a tagged value; null for anything else. */
    const oneKey = (e: t.Node): string | null => {
        if (e.type !== 'ObjectExpression' || e.properties.length !== 1) return null;
        const p = e.properties[0]!;
        if (p.type !== 'ObjectProperty' || p.computed) return null;
        return p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : null;
    };

    function rewriteTag(path: NodePath<t.TaggedTemplateExpression>, state: State) {
        const { quasi } = path.node;
        const values = quasi.expressions as t.Expression[];
        const open = values.flatMap((e, i) => (oneKey(e) === null ? [i] : []));
        if (!open.length) return;
        const texts = quasi.quasis.map((q) => q.value.cooked ?? q.value.raw);
        if (texts.every((s) => KEY_TEXT.test(s))) return;
        const taken = values.map(oneKey).filter((k): k is string => k !== null);
        const named = nameAll(
            open.map((i) => ({ source: sourceOf(state, values[i]!), expression: values[i]! })),
            taken
        );
        named.forEach((n, j) => {
            quasi.expressions[open[j]!] = T.objectExpression([T.objectProperty(T.identifier(n.name), n.expression)]);
        });
        placeholders(named).forEach((n) => warn(state, n));
        state.meta.rewritten++;
    }

    return {
        name: 'langsys-placeholders',
        pre(file) {
            this.meta = { warnings: [], rewritten: 0 };
            (file.metadata as unknown as { langsys: LangsysTransformMetadata }).langsys = this.meta;
            this.refCheck = null;
        },
        visitor: {
            Program(program, state) {
                const imported = program.node.body.some(
                    (s) =>
                        s.type === 'ImportDeclaration' &&
                        s.source.value === SOURCE &&
                        s.specifiers.some(
                            (x) =>
                                x.type === 'ImportSpecifier' &&
                                (x.imported.type === 'Identifier' ? x.imported.name : x.imported.value) === HOOK
                        )
                );
                if (!imported) return;
                program.traverse({
                    CallExpression(path) {
                        if (isT(path, path.node.callee)) rewriteCall(path, state, program);
                    },
                    TaggedTemplateExpression(path) {
                        if (isT(path, path.node.tag)) rewriteTag(path, state);
                    },
                });
                // The injected import and the variables are bindings a later pass reads from the
                // scope: one that removes an import nothing references would otherwise drop it.
                if (state.refCheck) program.scope.crawl();
            },
        },
        post() {
            const report = this.opts?.warn ?? ((message: string) => console.warn(message));
            const file = this.filename ?? 'unknown file';
            for (const w of this.meta.warnings) {
                report(
                    `langsys: ${file}${w.line ? `:${w.line}:${(w.column ?? 0) + 1}` : ''} — no placeholder name can be derived ` +
                        `from \`${w.source}\`, so it is named {${w.name}}. Name it yourself: write {name} in the text and pass it in params.`
                );
            }
        },
    };
}
