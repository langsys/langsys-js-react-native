import { describe, expect, it } from 'vitest';
describe('D', () => {
    it('one', () => expect(1).toBe(1));
    it.skip('skipped on purpose', () => expect(1).toBe(2));
});
