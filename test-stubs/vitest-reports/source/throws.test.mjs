import { describe, expect, it } from 'vitest';
describe('D', () => {
    it('one', () => {
        throw new TypeError('fetch failed');
    });
    it('two', () => expect(1).toBe(1));
});
