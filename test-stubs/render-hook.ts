import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

/**
 * Test-only: mounts a component that calls `hook` on every render, in a React tree as React Native
 * renders one, and hands back the latest value. `unmountAll` releases every tree it mounted.
 */
const mounted: ReactTestRenderer[] = [];

export function renderHook<T>(hook: () => T): () => T {
    const renders: T[] = [];
    function Probe(): null {
        renders.push(hook());
        return null;
    }
    act(() => {
        mounted.push(create(createElement(Probe)));
    });
    return () => renders[renders.length - 1] as T;
}

export function unmountAll(): void {
    act(() => {
        for (const renderer of mounted.splice(0)) renderer.unmount();
    });
}
