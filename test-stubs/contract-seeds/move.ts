import { seedFile, type KeySeed, type ProjectSeed } from '../contract-worlds.js';

// MOVE: translations under Header, nothing under Checkout, where the app now renders them.
const P1: ProjectSeed = {
    base_locale: 'en-us',
    target_locales: ['es-es'],
    phrases: [
        { category: 'Header', phrase: 'Buy now', translations: { 'es-es': 'Comprá ya' } },
        { category: 'Header', phrase: 'Not moved', translations: { 'es-es': 'Sin mover' } },
    ],
};
const KEYS: Record<string, KeySeed> = { 'k-writer': { project: 'p1', type: 'write' } };

export default seedFile('move', 6, { base: { projects: { p1: P1 }, keys: KEYS, count: 1 } });
