import { Component, createElement, type ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { LangsysConfigurationError as fromCore } from 'langsys-js-typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * WIRE-4 under `requireCredentials`: `init()` without a key leaves the client unconfigured and
 * does not throw, so the app boots; the framework's translate function, `useT()`'s `t`, throws the
 * core's `LangsysConfigurationError` at its first use instead. The option is the core's, inherited
 * through this package's config type under the same name (BIND-4). In-process, tier `n/a (pure)`.
 *
 * Its own file: each test file runs in a module graph of its own, so this `init()` is the first.
 */

// React Native's globals, in place before the core loads.
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LangsysApp, LangsysConfigurationError, createLocaleStore, useT } = await import('./index.js');
type Config = import('./index.js').iLangsysInitConfig;

let booted: { status: boolean } | undefined;

beforeAll(async () => {
    // Typed as this package's config, so the option is part of it by inheritance.
    const config: Config = {
        projectid: 'p1',
        key: '',
        UserLocaleStore: createLocaleStore('it-it'),
        requireCredentials: true,
    };
    booted = await LangsysApp.init(config);
});

afterAll(() => {
    delete (globalThis as Record<string, unknown>).window;
});

describe('WIRE-4 — requireCredentials with no credentials', () => {
    it('boot does not throw: init() resolves unconfigured', () => {
        expect(booted?.status).toBe(false);
        expect(LangsysApp.isConfigured()).toBe(false);
    });

    it("useT()'s t throws LangsysConfigurationError at first use", () => {
        const caught: unknown[] = [];
        class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
            override state = { failed: false };
            static getDerivedStateFromError() {
                return { failed: true };
            }
            override componentDidCatch(error: unknown) {
                caught.push(error);
            }
            override render() {
                return this.state.failed ? 'failed' : this.props.children;
            }
        }
        function Greeting(): string {
            return useT()('Hello', 'UI');
        }
        let renderer!: ReactTestRenderer;
        const quiet = console.error;
        console.error = () => {};
        try {
            act(() => {
                renderer = create(createElement(Boundary, null, createElement(Greeting)));
            });
        } finally {
            console.error = quiet;
        }
        expect(renderer.toJSON()).toBe('failed');
        expect(caught).toHaveLength(1);
        expect(caught[0]).toBeInstanceOf(LangsysConfigurationError);
        act(() => renderer.unmount());
    });

    it('the error class is the core’s', () => {
        expect(LangsysConfigurationError).toBe(fromCore);
    });
});
