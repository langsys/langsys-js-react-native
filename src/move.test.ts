import * as core from 'langsys-js-typescript';
import type { iCategories } from 'langsys-js-typescript';
import { act } from 'react-test-renderer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';
import { inCategory, isCategoryRef, useT } from './index.js';

/**
 * MOVE-4 through `useT()`, in-process: `t()` called with the core's `inCategory` renders the
 * previous category's translation while the current category has none, and the current one's once
 * it has one. The order is the core's; the binding's half is that `useT()` hands the category
 * reference to the core's `t` as given, and that `inCategory` is the core's own. No `init()` and
 * no server: the catalog is put in place with `seedCatalog`. Tier `n/a (pure)`.
 */

beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterAll(() => {
    unmountAll();
});

function seed(catalog: Record<string, Record<string, string | null>>): void {
    act(() => {
        core.LangsysApp.seedCatalog(catalog as unknown as iCategories, 'es-es');
    });
}

describe('MOVE-4 — a moved phrase through useT()', () => {
    it("renders the previous category's translation while the current one has none; the control renders source", () => {
        seed({ Header: { 'Buy now': 'Comprá ya', 'Not moved': 'Sin mover' } });
        const moved = renderHook(() => useT()('Buy now', inCategory('Checkout', { previousCategory: 'Header' })));
        const control = renderHook(() => useT()('Not moved', 'Checkout'));
        expect(moved()).toBe('Comprá ya');
        expect(control()).toBe('Not moved');
    });

    it("renders the current category's translation once it has one", () => {
        seed({ Header: { 'Buy now': 'Comprá ya' }, Checkout: { 'Buy now': 'Comprar ahora' } });
        const moved = renderHook(() => useT()('Buy now', inCategory('Checkout', { previousCategory: 'Header' })));
        expect(moved()).toBe('Comprar ahora');
    });

    it('the category reference is the core’s', () => {
        expect(inCategory).toBe(core.inCategory);
        expect(isCategoryRef(inCategory('Checkout', { previousCategory: 'Header' }))).toBe(true);
        expect(isCategoryRef('Checkout')).toBe(false);
    });
});
