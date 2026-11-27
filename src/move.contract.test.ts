import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startContractFixture, until, type ContractFixture } from '../test-stubs/contract-fixture.js';
import seeds from '../test-stubs/contract-seeds/move.js';
import type { World } from '../test-stubs/contract-worlds.js';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';

/**
 * MOVE-1, MOVE-3 and MOVE-4 through this binding, against the API on an SDK test clone (spec
 * CONF-2). The decisions are the core's: `useT()` returns the core's `t`, and `inCategory` is the
 * core's, re-exported by reference. This proves the binding's surface carries them end to end.
 *
 * The world's catalog holds `Buy now` and `Not moved` under `Header` and nothing under `Checkout`,
 * where the app now renders both. `Buy now` names `Header` as its previous category; `Not moved`,
 * the control, names none.
 *
 * The catalog is read in its data form, which says when a translation came from translation memory
 * (`memory_translated`): the API may fill the same text in a new category from memory with no move
 * at all, so only a translation an item holds itself shows the move.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, createLocaleStore, inCategory, useT } = await import('./index.js');

let fx: ContractFixture;
let w: World;

/** One item as the catalog's data form serves it. */
interface Row {
    type: 'phrase' | 'content_block';
    phrase: string | null;
    translation: string | null;
    memory_translated: boolean;
}

/** What the catalog serves at `es-es` under `category`, in its data form, read under the case's key. */
async function served(category: string): Promise<Row[]> {
    const { status, body } = await fx.api(
        `/translations/data?project_id=${encodeURIComponent(w.project())}&locale=es-es`,
        { key: w.key('k-writer') }
    );
    expect(status).toBe(200);
    return (body?.data?.[category] ?? []) as Row[];
}
const phraseRow = (rows: Row[], phrase: string) => rows.find((r) => r.type === 'phrase' && r.phrase === phrase);
/** The translation an item holds itself: not a memory match from the same text in another category. */
const own = (row: Row | undefined) => (row && !row.memory_translated ? (row.translation ?? undefined) : undefined);

beforeAll(async () => {
    fx = await startContractFixture();
    w = seeds.take('base');
    await fx.use(w);
    const res = await LangsysApp.init({
        projectid: w.project(),
        key: w.key('k-writer'),
        UserLocaleStore: createLocaleStore('es-es'),
        baseLocale: 'en-us',
        apiUrl: fx.baseUrl,
    });
    expect(res.status, 'init against the clone').toBe(true);
    await LangsysApp.translationsLoadingPromise;
});

afterAll(async () => {
    unmountAll();
    await fx?.stop();
    delete (globalThis as Record<string, unknown>).window;
});

describe('MOVE — a t() call through useT() names its previous category', () => {
    it('MOVE-4: a moved phrase renders its previous category’s translation; the control renders its source', async () => {
        expect(await served('Checkout')).toEqual([]);
        const moved = renderHook(() => useT()('Buy now', inCategory('Checkout', { previousCategory: 'Header' })));
        const control = renderHook(() => useT()('Not moved', 'Checkout'));
        expect(moved()).toBe('Comprá ya');
        expect(control()).toBe('Not moved');
    });

    it('MOVE-1, MOVE-3: both register under Checkout, and only the moved one takes its translation with it', async () => {
        await until(async () => {
            const checkout = await served('Checkout');
            return phraseRow(checkout, 'Buy now') !== undefined && phraseRow(checkout, 'Not moved') !== undefined;
        });
        const checkout = await served('Checkout');
        expect(own(phraseRow(checkout, 'Buy now'))).toBe('Comprá ya');
        // The control: the same API, given no previous category, copies nothing.
        expect(own(phraseRow(checkout, 'Not moved'))).toBeUndefined();
    });
});
