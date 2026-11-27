import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { everyText, phrasesIn } from '../../test-stubs/contract-held.js';
import { sleep, startContractFixture, until, type ContractFixture } from '../../test-stubs/contract-fixture.js';
import seeds from '../../test-stubs/contract-seeds/transform.js';
import type { World } from '../../test-stubs/contract-worlds.js';

/**
 * VAR-1 and VAR-6 against the API on an SDK test clone (spec CONF-2, tier `contract`): with the
 * placeholder transform in the build, a value interpolated into a `t()` text is a placeholder, and
 * travels as its param. Each component is rendered for two users (or two counts), and the API holds
 * one phrase carrying the placeholder, never a value, while each render shows its own value.
 *
 * Control, in the same session: the same source left untransformed (an app without the plugin)
 * registers a phrase per user, so the API would have accepted the per-user phrases whose absence
 * the transformed renders show.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, createLocaleStore } = await import('../index.js');
const transformed = await import('../../test-stubs/fixtures/transform-app.js');
const untransformed = await import('../../test-stubs/fixtures/transform-app.untransformed.js');

let fx: ContractFixture;
let w: World;
const mounted: ReactTestRenderer[] = [];
const held = () => fx.held(w.key('k-writer'), w.project(), 'en-us');

/** The text a component renders, as React Native's `<Text>` holds it. */
function rendered(element: ReactElement): string {
    let renderer!: ReactTestRenderer;
    act(() => {
        renderer = create(element);
    });
    mounted.push(renderer);
    const json = renderer.toJSON() as { children?: string[] } | null;
    return (json?.children ?? []).join('');
}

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
});

afterAll(async () => {
    act(() => {
        for (const r of mounted.splice(0)) r.unmount();
    });
    await fx?.stop();
    delete (globalThis as Record<string, unknown>).window;
});

describe('VAR-1, VAR-6 — through the transform, one phrase per sentence, whoever it is shown to', () => {
    it('the fixtures are one source, so the control differs from the case only by the transform', () => {
        const read = (name: string) =>
            readFileSync(new URL(`../../test-stubs/fixtures/${name}`, import.meta.url), 'utf8');
        expect(read('transform-app.untransformed.ts')).toBe(read('transform-app.ts'));
    });

    it('each render shows its own value', () => {
        expect(rendered(createElement(transformed.Greeting, { user: { firstName: 'Ana' } }))).toBe('Welcome back, Ana');
        expect(rendered(createElement(transformed.Greeting, { user: { firstName: 'Bruno' } }))).toBe(
            'Welcome back, Bruno'
        );
        expect(rendered(createElement(transformed.Cart, { items: ['a'] }))).toBe('You have 1 items in your cart');
        expect(rendered(createElement(transformed.Cart, { items: ['a', 'b', 'c'] }))).toBe(
            'You have 3 items in your cart'
        );
    });

    it('control: the untransformed source registers a phrase per user, which the API accepts', async () => {
        expect(rendered(createElement(untransformed.Greeting, { user: { firstName: 'Carla' } }))).toBe(
            'Welcome back, Carla'
        );
        await until(async () => phrasesIn(await held(), 'Account').includes('Welcome back, Carla'));
    });

    it('the API holds the placeholder phrase once per sentence, and no value anywhere', async () => {
        await until(async () => {
            const h = await held();
            return (
                phrasesIn(h, 'Account').includes('Welcome back, {first_name}') &&
                phrasesIn(h, 'Cart').includes('You have {items_count} items in your cart')
            );
        });
        // Past another flush, so a per-user phrase sent after the placeholder one would have landed too.
        await sleep(1500);
        const h = await held();
        expect(phrasesIn(h, 'Account')).toEqual(['Welcome back, Carla', 'Welcome back, {first_name}']);
        expect(phrasesIn(h, 'Cart')).toEqual(['You have {items_count} items in your cart']);
        for (const value of ['Ana', 'Bruno', 'You have 1 items', 'You have 3 items']) {
            expect(
                everyText(h).some((text) => text.includes(value)),
                value
            ).toBe(false);
        }
    });
});
