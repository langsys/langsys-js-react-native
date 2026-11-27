import { beforeAll, describe, expect, it } from 'vitest';
beforeAll(async () => {
    throw new Error('seed not landed: probe-world a run has used this world, so reseed the clone');
});
describe('D', () => {
    it('one', () => expect(1).toBe(1));
    it('two', () => expect(1).toBe(1));
});
