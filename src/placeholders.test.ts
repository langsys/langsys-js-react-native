import * as core from 'langsys-js-typescript';
import type { iCategories } from 'langsys-js-typescript';
import { act } from 'react-test-renderer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';
import { useT } from './index.js';

/**
 * TOK-5 and VAR-7 through `useT()`, in-process (tier `n/a (pure)`). Both decisions are the core's,
 * in the `t` that `useT()` returns by reference; the binding's half is that the hook hands each
 * form to it as written, which shows in what renders. No `init()` and no server: the catalog is put
 * in place with `seedCatalog`. That a tagged value the core cannot name registers nothing, with its
 * debug notice, is the core's VAR-7 row.
 */

beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    act(() => {
        core.LangsysApp.seedCatalog(
            {
                UI: { 'Hello {name}': 'Hola {name}' },
                __uncategorized__: {
                    'Welcome back, {first_name}': 'Bienvenida, {first_name}',
                    'Welcome back, Carla': 'Bienvenida de nuevo, Carla',
                },
            } as unknown as iCategories,
            'es-es'
        );
    });
});

afterAll(() => {
    unmountAll();
});

describe('TOK-5 — %name% is the same placeholder as {name}', () => {
    it('both forms fill from the same param through useT()', () => {
        // The core's types read params from `{name}` only, so the phrase is typed as a string here.
        const phrase: string = 'Welcome, %name%';
        const percent = renderHook(() => useT()(phrase, 'UI', { name: 'Ana' }));
        const braced = renderHook(() => useT()('Welcome, {name}', 'UI', { name: 'Ana' }));
        expect(percent()).toBe('Welcome, Ana');
        expect(braced()).toBe('Welcome, Ana');
    });

    it('a catalogued {name} phrase looked up through useT() fills from params', () => {
        const hello = renderHook(() => useT()('Hello {name}', 'UI', { name: 'Ana' }));
        expect(hello()).toBe('Hola Ana');
    });
});

describe('VAR-7 — a tagged value the core cannot name is rendered as written, never looked up', () => {
    // A tag holding a plain value is what `t\`…${value}\`` is without the transform.
    it('a plain value: the text as written, though the catalog holds a translation of that text', () => {
        const name = 'Carla';
        const plain = renderHook(() => useT()`Welcome back, ${name}`);
        expect(plain()).toBe('Welcome back, Carla');
    });

    it('control: the same text through the call form is looked up, and renders its translation', () => {
        const name = 'Carla';
        const called = renderHook(() => useT()(`Welcome back, ${name}`));
        expect(called()).toBe('Bienvenida de nuevo, Carla');
    });

    it('control: a value named as a one-key object is looked up as its placeholder phrase', () => {
        const first_name = 'Carla';
        const named = renderHook(() => useT()`Welcome back, ${{ first_name }}`);
        expect(named()).toBe('Bienvenida, Carla');
    });
});
