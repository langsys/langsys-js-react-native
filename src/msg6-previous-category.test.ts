import type { iCategories } from 'langsys-js-typescript';
import { act } from 'react-test-renderer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderHook, unmountAll } from '../test-stubs/render-hook.js';

/**
 * MSG-5 and MSG-6's previous category, through this binding: with the messages category `Messages`
 * and its previous category `Errors`, configured through `init()` as the core defines them, a
 * template whose translation the catalog holds only under `Errors` renders that translation
 * through `useServerMessage()`, after the lookup under `Messages` and before the fallback to
 * `message`. The decision is the core's (`renderServerMessage` calls `t()` in the move form); the
 * binding's half is that both settings reach it through this package's `iLangsysInitConfig` by
 * inheritance (BIND-4), and that the hook renders what the core renders.
 *
 * In-process, tier `n/a (pure)`. The API address is one nothing listens on, so authorization
 * fails and nothing is fetched; the catalog is the test's own, put in place with `seedCatalog`.
 * What a server registers is MSG-7's and MSG-8's, not a client's.
 *
 * Its own file: each test file runs in a module graph of its own, so this `init()` is the first.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, createLocaleStore, useServerMessage } = await import('./index.js');
type Config = import('./index.js').iLangsysInitConfig;
type ServerMessage = import('./index.js').ServerMessage;

const MOVED: ServerMessage = {
    template: 'The {field} field is required.',
    params: { field: 'email' },
    message: 'The email field is required.',
};
const BOTH: ServerMessage = { template: 'Too many attempts.', params: {}, message: 'Too many attempts.' };
const NEITHER: ServerMessage = {
    template: 'The {field} is taken.',
    params: { field: 'name' },
    message: 'The name is taken.',
};

beforeAll(async () => {
    const quiet = {
        log: console.log,
        info: console.info,
        warn: console.warn,
        error: console.error,
        debug: console.debug,
    };
    Object.assign(console, { log() {}, info() {}, warn() {}, error() {}, debug() {} });
    try {
        // Typed as this package's config, so both settings are part of it by inheritance.
        const config: Config = {
            projectid: 'p1',
            key: 'k1',
            UserLocaleStore: createLocaleStore('es-es'),
            baseLocale: 'en-us',
            apiUrl: 'http://127.0.0.1:9/api',
            messagesCategory: 'Messages',
            messagesPreviousCategory: 'Errors',
        };
        await LangsysApp.init(config);
        await LangsysApp.translationsLoadingPromise;
    } finally {
        Object.assign(console, quiet);
    }
    act(() => {
        LangsysApp.seedCatalog(
            {
                Errors: {
                    'The {field} field is required.': 'El campo {field} es obligatorio.',
                    'Too many attempts.': 'Demasiados intentos (Errors).',
                },
                Messages: { 'Too many attempts.': 'Demasiados intentos.' },
            } as unknown as iCategories,
            'es-es'
        );
    });
});

afterAll(() => {
    unmountAll();
    delete (globalThis as Record<string, unknown>).window;
});

const rendered = (entries: ServerMessage[], category?: string): string[] =>
    entries.map((entry) => renderHook(() => useServerMessage(entry, category))());

describe('a renamed messages category (MSG-6), rendered through useServerMessage (MSG-5)', () => {
    it("renders the previous category's translation, after the new category's and before message", () => {
        expect(rendered([MOVED, BOTH, NEITHER])).toEqual([
            'El campo email es obligatorio.',
            'Demasiados intentos.',
            'The name is taken.',
        ]);
    });

    it('a category given at the call that is not the configured one names no move', () => {
        expect(rendered([MOVED, BOTH], 'Errors')).toEqual([
            'El campo email es obligatorio.',
            'Demasiados intentos (Errors).',
        ]);
        expect(rendered([MOVED, BOTH], 'Notices')).toEqual(['The email field is required.', 'Too many attempts.']);
    });
});
