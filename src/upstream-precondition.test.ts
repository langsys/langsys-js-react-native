import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as core from 'langsys-js-typescript';
import { derivePlaceholderNames } from 'langsys-js-typescript/pure';
import { describe, expect, it } from 'vitest';

/**
 * Guards the bench, not the binding: the core build under test is the one this package's
 * dependency range names, and it carries every name the binding imports or forwards. When it does
 * not, this suite fails here, loudly, rather than as a scatter of import errors that read like
 * binding defects.
 */

const require = createRequire(import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    dependencies: Record<string, string>;
};
const installed = JSON.parse(readFileSync(require.resolve('langsys-js-typescript/package.json'), 'utf8')) as {
    version: string;
};

describe('upstream precondition — the core build under test', () => {
    it('positive control: the package resolves and its long-standing surface is present', () => {
        // Present in every published build. If this fails, nothing below is evidence: the module
        // is not loading at all.
        expect(typeof core.canonicalizeLocale).toBe('function');
        expect(typeof core.LangsysApp.getCountries).toBe('function');
    });

    it('is the release the dependency range names', () => {
        expect(manifest.dependencies['langsys-js-typescript']).toBe('^0.7.5');
        const [major, minor, patch] = installed.version.split('.').map(Number);
        expect(major).toBe(0);
        expect(minor).toBe(7);
        expect(patch).toBeGreaterThanOrEqual(5);
    });

    it('carries every name this binding imports or forwards', () => {
        for (const fn of [
            core.setPersistStorage,
            core.setWriteGrant,
            core.setTeardownSignal,
            core.renderServerMessage,
            core.resolveServerMessages,
            core.inCategory,
            core.isCategoryRef,
            core.localeHeaders,
            derivePlaceholderNames,
        ]) {
            expect(typeof fn).toBe('function');
        }
        for (const cls of [core.SnapshotError, core.LangsysConfigurationError, core.LegacyFormatError]) {
            expect(typeof cls).toBe('function');
        }
        for (const method of [
            'seedCatalog',
            'loadSnapshot',
            'isConfigured',
            'localeHeaders',
            'getLocales',
            'getLocalesFlat',
            'getLocalesData',
            'getCurrencies',
            'getDialCodes',
        ] as const) {
            expect(typeof core.LangsysApp[method], method).toBe('function');
        }
        for (const signal of [core.writeEnabled, core.autoDiscovery]) {
            expect(typeof signal.subscribe).toBe('function');
            expect(typeof signal.get).toBe('function');
        }
    });
});
