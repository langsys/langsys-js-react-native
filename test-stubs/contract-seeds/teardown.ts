import { seedFile, type KeySeed, type ProjectSeed } from '../contract-worlds.js';

// REG-3: a write session on a project holding one phrase. Each case registers a phrase of its own.
const P1: ProjectSeed = { base_locale: 'en-us', phrases: [{ category: 'UI', phrase: 'Known' }] };
const KEYS: Record<string, KeySeed> = { 'k-writer': { project: 'p1', type: 'write' } };

export default seedFile('teardown', 1, { base: { projects: { p1: P1 }, keys: KEYS, count: 1 } });
