import { seedFile, type KeySeed, type ProjectSeed } from '../contract-worlds.js';

// MIG: the catalog holds the source value of one key and knows nothing of the key itself.
const P1: ProjectSeed = {
    base_locale: 'en-us',
    target_locales: ['es-es'],
    phrases: [{ category: 'checkout', phrase: 'Place order', translations: { 'es-es': 'Realizar pedido' } }],
};
const KEYS: Record<string, KeySeed> = { 'k-writer': { project: 'p1', type: 'write' } };

export default seedFile('legacy-keys', 2, { base: { projects: { p1: P1 }, keys: KEYS, count: 1 } });
