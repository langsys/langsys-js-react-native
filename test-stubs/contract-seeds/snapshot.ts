import { seedFile, type KeySeed, type ProjectSeed } from '../contract-worlds.js';

// SNAP: the catalog holds a phrase the bundled snapshot has and one it lacks; a read key registers nothing.
const P1: ProjectSeed = {
    base_locale: 'en-us',
    target_locales: ['es-es'],
    phrases: [
        { category: 'Marketing', phrase: 'Pricing', translations: { 'es-es': 'Precios' } },
        { category: 'Marketing', phrase: 'Checkout', translations: { 'es-es': 'Pagar' } },
    ],
};
const KEYS: Record<string, KeySeed> = { 'k-reader': { project: 'p1', type: 'read' } };

export default seedFile('snapshot', 3, { base: { projects: { p1: P1 }, keys: KEYS, count: 1 } });
