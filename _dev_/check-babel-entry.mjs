#!/usr/bin/env node
/**
 * The placeholder transform as an app loads it (spec VAR-6): by its package name, from the tarball
 * `npm pack` builds, through the app's Babel config.
 *
 * Builds and packs this package, installs the tarball into a scratch app directory (its other
 * dependencies linked from this checkout's `node_modules`), and runs `@babel/core` there with
 * `plugins: ['langsys-js-react-native/babel']`. Passes when Babel resolves the plugin through the
 * package's `exports` to the packed `dist/babel.js`, a `t` that `useT()` bound is rewritten, and
 * another function named `t` is left alone. Exit 1 otherwise.
 */
import { execFileSync } from 'node:child_process';
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    realpathSync,
    renameSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = realpathSync(mkdtempSync(join(tmpdir(), 'rn-babel-entry-')));
process.on('exit', () => rmSync(APP, { recursive: true, force: true }));

execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore' });
const tarball = execFileSync('npm', ['pack', '--silent', '--pack-destination', APP], { cwd: ROOT, encoding: 'utf8' })
    .trim()
    .split('\n')
    .pop();
const modules = join(APP, 'node_modules');
mkdirSync(modules);
execFileSync('tar', ['-xzf', join(APP, tarball), '-C', modules]);
renameSync(join(modules, 'package'), join(modules, 'langsys-js-react-native'));
for (const name of readdirSync(join(ROOT, 'node_modules'))) {
    if (name.startsWith('.') || name === 'langsys-js-react-native') continue;
    symlinkSync(join(ROOT, 'node_modules', name), join(modules, name));
}

writeFileSync(join(APP, 'babel.config.js'), "module.exports = { plugins: ['langsys-js-react-native/babel'] };\n");
const appRequire = createRequire(join(APP, 'App.js'));
const babel = appRequire('@babel/core');
const source = [
    "import { useT } from 'langsys-js-react-native';",
    'export function Greeting({ user }) { const t = useT(); return t(`Welcome back, ${user.firstName}`, "Account"); }',
    'export function Other({ name }) { const t = (s) => s; return t(`Hi ${name}`); }',
].join('\n');
const out = babel.transformSync(source, {
    filename: join(APP, 'App.js'),
    cwd: APP,
    configFile: join(APP, 'babel.config.js'),
    babelrc: false,
}).code;
const resolved = appRequire.resolve('langsys-js-react-native/babel');

const checks = [
    ['resolves to the packed dist/babel.js', resolved === join(modules, 'langsys-js-react-native', 'dist', 'babel.js')],
    [
        'rewrites the t that useT() bound',
        out.includes('t("Welcome back, {first_name}", "Account", {') && out.includes('first_name: user.firstName'),
    ],
    ['leaves another t alone', out.includes('return t(`Hi ${name}`);')],
];
console.log(`packed: ${tarball}\nresolved: ${resolved.slice(APP.length + 1)}\n\n${out}\n`);
for (const [what, ok] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
