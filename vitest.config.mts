import { transformAsync } from '@babel/core';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig, type Plugin } from 'vitest/config';
import langsysPlaceholders from './src/transform/babel.js';

/**
 * The placeholder transform (`langsys-js-react-native/babel`), run on the test fixtures as Metro
 * runs it from an app's Babel config: before anything else compiles the file. Only the fixtures
 * under `test-stubs/fixtures/` take it, and `*.untransformed.*` is left as written, as an app
 * without the plugin is. `RN_CONTRACT_MUTATION=no-transform` turns it off (CONF-3).
 */
function placeholderTransform(): Plugin {
    return {
        name: 'langsys-placeholders',
        enforce: 'pre',
        async transform(code, id) {
            if (process.env.RN_CONTRACT_MUTATION === 'no-transform') return null;
            const file = id.split('?')[0]!;
            if (!/\/test-stubs\/fixtures\/[^/]+\.ts$/.test(file) || file.includes('.untransformed.')) return null;
            const out = await transformAsync(code, {
                filename: file,
                babelrc: false,
                configFile: false,
                sourceMaps: true,
                plugins: [langsysPlaceholders],
                parserOpts: { plugins: ['typescript'] },
            });
            return out?.code ? { code: out.code, map: out.map } : null;
        },
    };
}

export default defineConfig({
    plugins: [placeholderTransform()],
    resolve: {
        alias: {
            'react-native': fileURLToPath(new URL('./test-stubs/react-native.ts', import.meta.url)),
            // Fixtures import the package by its name, as an app does; it resolves to this source.
            'langsys-js-react-native': fileURLToPath(new URL('./src/index.ts', import.meta.url)),
        },
    },
    test: {
        environment: 'node',
        // Two projects. `unit` is `npm test`: no clone, no listening socket. `contract` is
        // `npm run test:contract`: the files that run against an SDK test clone, a real Langsys API
        // (spec CONF-2, contract-fixture/README.md), and throw without one, since a contract test
        // never passes by skipping. Every request there is a real one and the clock waits in real
        // time, so a case and a hook get the time a real API takes.
        projects: [
            {
                extends: true,
                test: {
                    name: 'unit',
                    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
                    exclude: [...configDefaults.exclude, '**/*.contract.test.ts{,x}'],
                },
            },
            {
                extends: true,
                test: {
                    name: 'contract',
                    include: ['src/**/*.contract.test.ts', 'src/**/*.contract.test.tsx'],
                    testTimeout: 120_000,
                    hookTimeout: 60_000,
                    // One file at a time: each is timing-sensitive against a real API.
                    fileParallelism: false,
                },
            },
        ],
    },
});
