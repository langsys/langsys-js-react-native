import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sleep, startContractFixture, type ContractFixture } from '../test-stubs/contract-fixture.js';
import { phrasesIn } from '../test-stubs/contract-held.js';
import seeds from '../test-stubs/contract-seeds/teardown.js';
import type { World } from '../test-stubs/contract-worlds.js';

/**
 * REG-3 on React Native, against the API on an SDK test clone (spec CONF-2, tier `contract`).
 *
 * React Native defines `window` and no `document`, so the core's browser teardown listeners do not
 * exist; the binding supplies the signal instead, from `AppState`. The scenario that separates
 * "flushed on departure" from "sent eventually": the first send is refused by a seeded fault, so
 * REG-8 backoff holds the phrase for three seconds after the refusal. Leaving the foreground inside
 * that window must land it in the catalog the API serves. The control is the same session without
 * the departure: the API would accept the phrase (a write key, the fault consumed), and inside the
 * window it has not arrived.
 *
 * Every assertion reads what the API holds, never what the SDK sent.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;

const { emitAppState } = await import('../test-stubs/react-native.js');
const { LangsysApp, createLocaleStore, writeEnabled } = await import('./index.js');

const SETTLE_MS = 1200; // past the ~400ms debounce and the refused send, well short of the 3s backoff
const WINDOW_MS = 2800; // from the miss: the retry after the refused send cannot come before 3.4s
const REFUSE_NEXT_SEND = [{ method: 'POST', path: '/translatable-items', times: 1, status: 500 }];

let fx: ContractFixture;
let w: World;
const registered = async () => phrasesIn(await fx.held(w.key('k-writer'), w.project(), 'en-us'), 'UI');

beforeAll(async () => {
    fx = await startContractFixture();
    w = seeds.take('base');
    await fx.use(w);
    const res = await LangsysApp.init({
        projectid: w.project(),
        key: w.key('k-writer'),
        UserLocaleStore: createLocaleStore('en-us'),
        baseLocale: 'en-us',
        apiUrl: fx.baseUrl,
    });
    expect(res.status, 'init against the clone').toBe(true);
    await LangsysApp.translationsLoadingPromise;
    expect(writeEnabled.get(), 'the API computed a write-enabled session').toBe(true);
});

afterAll(async () => {
    await fx?.stop();
    delete (globalThis as Record<string, unknown>).window;
});

beforeEach(async () => {
    emitAppState('active');
    await fx.update(w, { faults: REFUSE_NEXT_SEND });
});

describe('REG-3 — what is queued when the app leaves the foreground is sent', () => {
    it('a phrase held by backoff lands when the app leaves the foreground', async () => {
        const missAt = Date.now();
        LangsysApp.t('Queued at departure', 'UI');
        await sleep(SETTLE_MS);
        expect(await registered(), 'the first send was refused, so the phrase is held').not.toContain(
            'Queued at departure'
        );

        emitAppState('background');
        while (!(await registered()).includes('Queued at departure') && Date.now() - missAt < WINDOW_MS) {
            await sleep(100);
        }
        expect(await registered()).toContain('Queued at departure');
        expect(Date.now() - missAt, 'it landed inside the backoff window, so the departure sent it').toBeLessThan(
            WINDOW_MS
        );
    });

    it('control: without a departure the same held phrase has not landed inside the window', async () => {
        const missAt = Date.now();
        LangsysApp.t('Held without departure', 'UI');
        await sleep(WINDOW_MS - (Date.now() - missAt));
        expect(await registered()).not.toContain('Held without departure');
        // And the API accepts it once the backoff lets the queue send again.
        const deadline = Date.now() + 10_000;
        while (!(await registered()).includes('Held without departure') && Date.now() < deadline) await sleep(500);
        expect(await registered(), 'the API would have accepted it: the absence above is the backoff').toContain(
            'Held without departure'
        );
    });
});
