import { defineConfig } from 'tsup';

export default defineConfig({
    // `babel` is the placeholder transform, loaded by the app's Babel config at build time
    // (`plugins: ['langsys-js-react-native/babel']`), never imported by the app.
    entry: { index: 'src/index.ts', babel: 'src/transform/babel.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    target: 'es2021',
    treeshake: true,
    splitting: false,
    minify: false,
    // Provided by the consuming app — never bundle them.
    external: ['react', 'react-native'],
});
