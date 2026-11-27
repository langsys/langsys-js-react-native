import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anyPhrase, sleep, startContractFixture, until, type ContractFixture } from '../test-stubs/contract-fixture.js';
import { phrasesIn } from '../test-stubs/contract-held.js';
import seeds from '../test-stubs/contract-seeds/legacy-keys.js';
import type { World } from '../test-stubs/contract-worlds.js';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';

/**
 * The legacy-key mode (MIG) reaches the core through this binding's `init` untouched. The React
 * Native shape is a source-language JSON file bundled with the app and passed as `legacyKeys`.
 *
 * Against the API on an SDK test clone (spec CONF-2, tier `contract`): the catalog holds the
 * Spanish translation of "Place order" and knows nothing of the key `checkout.submit` (the seed
 * check confirms both before the case acts), so rendering the key as the translation is possible
 * only if the file arrived. A new key registers its source value under the key's namespace, and
 * the key string itself is never registered, though the API takes such a string from this write
 * key: the case sends one itself, last, and the clone holds it.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, createLocaleStore, useT } = await import('./index.js');

// What `import en from './locales/en.json'` gives an app.
const EN_JSON = { checkout: { submit: 'Place order', cancel: 'Cancel order' } };

let fx: ContractFixture;
let w: World;
const held = () => fx.held(w.key('k-writer'), w.project(), 'en-us');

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
        legacyKeys: [{ name: 'en.json', data: EN_JSON }],
    });
    expect(res.status, 'init against the clone').toBe(true);
    await LangsysApp.translationsLoadingPromise;
});

afterAll(async () => {
    unmountAll();
    await fx?.stop();
    delete (globalThis as Record<string, unknown>).window;
});

describe('MIG — a bundled key file passes through init untouched', () => {
    it('a key renders the translation of its source value, through useT()', () => {
        const latest = renderHook(() => useT()('checkout.submit'));
        expect(latest()).toBe('Realizar pedido');
    });

    it("a new key registers its value under the key's namespace, never the key", async () => {
        LangsysApp.t('checkout.cancel');
        await until(async () => phrasesIn(await held(), 'checkout').includes('Cancel order'));
        // Past another flush, so a key sent after the value would have landed too.
        await sleep(1500);
        expect(anyPhrase(await held())).not.toContain('checkout.cancel');

        // Control: the API accepts a key-shaped string from this write key, so the absence above is
        // the binding's never sending it, not the API's refusing it.
        const sent = await fx.api('/translatable-items', {
            key: w.key('k-writer'),
            method: 'POST',
            body: {
                project_id: w.project(),
                translatable_items: [{ type: 'phrase', phrase: 'checkout.refund', category: 'checkout' }],
            },
        });
        expect(sent.status, 'the API takes the key-shaped string').toBeLessThan(300);
        await until(async () => anyPhrase(await held()).includes('checkout.refund'));
    });
});
