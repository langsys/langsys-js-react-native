import * as core from 'langsys-js-typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startContractFixture, type ContractFixture } from '../test-stubs/contract-fixture.js';
import seeds from '../test-stubs/contract-seeds/snapshot.js';
import type { World } from '../test-stubs/contract-worlds.js';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';

/**
 * SNAP-2 and SNAP-3 through this binding, against the API on an SDK test clone (spec CONF-2): a
 * snapshot bundled with the app is the first render's catalog and stays a cache. Before `init()`,
 * a phrase the snapshot lacks renders its source text; once `init()` runs, it renders the
 * catalog's translation, and the snapshot's phrase still renders.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, createLocaleStore, useT } = await import('./index.js');

let fx: ContractFixture;
let w: World;

beforeAll(async () => {
    fx = await startContractFixture();
    w = seeds.take('base');
    await fx.use(w);
});

afterAll(async () => {
    unmountAll();
    await fx?.stop();
    delete (globalThis as Record<string, unknown>).window;
});

describe('SNAP-2 and SNAP-3 — once init() runs, the catalog is the source', () => {
    it('a phrase the snapshot lacks shows source text, then the fetched translation', async () => {
        // What `require('./langsys-snapshot.json')` gives an app: the parsed document.
        const bundled = JSON.parse(
            JSON.stringify(
                core.buildSnapshot({
                    projectId: w.project(),
                    baseLocale: 'en-us',
                    catalogs: { 'es-es': { Marketing: { Pricing: 'Precios' } } },
                    categories: ['Marketing'],
                    generatedAt: new Date('2026-11-26T12:00:00Z'),
                })
            )
        ) as core.CatalogSnapshot;
        expect(LangsysApp.loadSnapshot(bundled, 'es-es')).toBe(true);
        const checkout = renderHook(() => useT()('Checkout', 'Marketing'));
        const pricing = renderHook(() => useT()('Pricing', 'Marketing'));
        expect(checkout()).toBe('Checkout');
        expect(pricing()).toBe('Precios');

        const res = await LangsysApp.init({
            projectid: w.project(),
            key: w.key('k-reader'),
            UserLocaleStore: createLocaleStore('es-es'),
            baseLocale: 'en-us',
            apiUrl: fx.baseUrl,
        });
        expect(res.status, 'init against the clone').toBe(true);
        await LangsysApp.translationsLoadingPromise;
        await new Promise((r) => setTimeout(r, 50));
        expect(checkout()).toBe('Pagar');
        expect(pricing()).toBe('Precios');
    });
});
