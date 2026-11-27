import { beforeEach, describe, expect, it } from 'vitest';
beforeEach(() => {
    throw new Error('the forwarder refused the case setup');
});
describe('D', () => {
    it('one', () => expect(1).toBe(1));
    it('two', () => expect(1).toBe(1));
});
