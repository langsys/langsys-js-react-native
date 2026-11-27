import { seedFile, type KeySeed, type ProjectSeed } from '../contract-worlds.js';

// VAR-1, VAR-6: a write session on an empty project, so every phrase it holds is one the app registered.
const P1: ProjectSeed = { base_locale: 'en-us', target_locales: ['es-es'] };
const KEYS: Record<string, KeySeed> = { 'k-writer': { project: 'p1', type: 'write' } };

export default seedFile('transform', 4, { base: { projects: { p1: P1 }, keys: KEYS, count: 1 } });
