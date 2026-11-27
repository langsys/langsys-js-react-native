import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';

/**
 * WIRE-4 with `requireCredentials` off, the default: an app with no API key or project id boots,
 * and renders its source text with params filled through `useT()`, the framework's translate
 * function here. The decision is the core's; the binding's half is that boot through this
 * package's `init` does not throw and the hook renders what the core renders. In-process, tier
 * `n/a (pure)`: with no credentials the core has nothing to send, and the request count below is
 * the read-back of that (CONF-2's "never attempt" clause, proven at the transport seam).
 *
 * Its own file: each test file runs in a module graph of its own, so this `init()` is the first.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, createLocaleStore, useT } = await import('./index.js');

/** Every request sent through `fetch`, counted at the transport seam and passed on unchanged. */
const requests: string[] = [];

beforeAll(() => {
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        requests.push(input instanceof Request ? input.url : String(input));
        return realFetch(input, init);
    });
});

afterAll(() => {
    unmountAll();
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>).window;
});

describe('WIRE-4 — an app with no credentials', () => {
    it('boots, renders source with params filled through useT(), and sends nothing', async () => {
        let boot: Promise<unknown> | undefined;
        expect(() => {
            boot = LangsysApp.init({ projectid: '', key: '', UserLocaleStore: createLocaleStore('it-it') });
        }).not.toThrow();
        await boot;
        expect(LangsysApp.isConfigured()).toBe(false);

        const greeting = renderHook(() => useT()('Hello {name}', 'UI', { name: 'Ana' }));
        await new Promise((r) => setTimeout(r, 700));
        expect(greeting()).toBe('Hello Ana');
        expect(requests).toEqual([]);
    });

    // Last in the file: it configures the core. Port 9 refuses the connection, so nothing answers.
    it('firing control: the same count sees the request a configured init sends', async () => {
        await LangsysApp.init({
            projectid: '00000000-0000-4000-8000-000000000000',
            key: 'unit-control',
            UserLocaleStore: createLocaleStore('it-it'),
            apiUrl: 'http://127.0.0.1:9/api',
        });
        expect(requests.some((url) => url.includes('/authorize-project/'))).toBe(true);
    });
});
