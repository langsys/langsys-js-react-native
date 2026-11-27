import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readReport, summarize, verdict } from '../_dev_/vitest-report.mjs';

/**
 * How `_dev_/mutations.mjs` reads a vitest report (spec CONF-3).
 *
 * A file that failed to load, or whose `beforeAll` threw, ran none of its tests, so it says
 * nothing about the mutation; such a run, or one that wrote no report, leaves it inconclusive.
 * Otherwise a unit run is killed by any test that failed: the unit project runs in-process on the
 * same worktree its baseline passed on, so what changed is the mutation. A contract run reaches
 * the clone through the forwarder, which can fail on its own, and vitest reports a failing
 * `beforeEach` or `afterEach` as a failed test, so there only a failed assertion kills; a test
 * that threw any other error leaves the run inconclusive.
 *
 * The report is a real one, written by the vitest this package runs over
 * `test-stubs/vitest-reports/source/`: `node test-stubs/vitest-reports/regenerate.mjs`.
 */

interface Report {
    numTotalTests: number;
    testResults: Array<{ name: string }>;
}
const FULL = JSON.parse(
    readFileSync(join(__dirname, '..', 'test-stubs', 'vitest-reports', 'kinds.json'), 'utf8')
) as Report;
const of = (...files: string[]): Report => ({
    ...FULL,
    testResults: FULL.testResults.filter((f) => files.some((file) => f.name === `/ROOT/${file}`)),
});
const HOOK_ERROR = 'seed not landed: probe-world a run has used this world, so reseed the clone';
const ASSERTION = 'AssertionError: expected 1 to be 2 // Object.is equality';

describe('positive control: the report holds each kind of file', () => {
    it('a failed assertion, a beforeEach and a beforeAll that threw, a pass with a skip, a test that threw', () => {
        expect(FULL.testResults.map((f) => f.name).sort()).toEqual([
            '/ROOT/assert.test.mjs',
            '/ROOT/each.test.mjs',
            '/ROOT/hook.test.mjs',
            '/ROOT/pass.test.mjs',
            '/ROOT/throws.test.mjs',
        ]);
    });
});

describe('a baseline is green only when every test in it passed', () => {
    it('counts the broken file, the tests its hook skipped, every failed test and a deliberate skip', () => {
        const run = summarize(FULL, '/ROOT');
        expect(run.ran).toBe(10);
        expect(run.files.size).toBe(5);
        expect(run.notPassed).toEqual([
            { file: 'assert.test.mjs', test: 'D > one' },
            { file: 'each.test.mjs', test: 'D > one' },
            { file: 'each.test.mjs', test: 'D > two' },
            { file: 'hook.test.mjs', test: HOOK_ERROR },
            { file: 'hook.test.mjs', test: 'D > one' },
            { file: 'hook.test.mjs', test: 'D > two' },
            { file: 'pass.test.mjs', test: 'D > skipped on purpose' },
            { file: 'throws.test.mjs', test: 'D > one' },
        ]);
    });
});

describe('a unit run’s verdict', () => {
    const unit = (...files: string[]) => verdict(summarize(of(...files), '/ROOT'), [], 'unit');

    it('a failed assertion kills the mutation, and only that test is red', () => {
        const v = unit('assert.test.mjs');
        expect(v.verdict).toBe('killed');
        expect(v.red).toEqual([{ file: 'assert.test.mjs', test: 'D > one', reason: ASSERTION }]);
    });

    it('a beforeEach that threw, or a test that threw, kills it too', () => {
        expect(unit('each.test.mjs').verdict).toBe('killed');
        expect(unit('throws.test.mjs').verdict).toBe('killed');
    });

    it('a beforeAll that threw leaves it inconclusive, naming the file and the hook’s error', () => {
        const v = unit('hook.test.mjs');
        expect(v.verdict).toBe('inconclusive');
        expect(v.red).toEqual([]);
        expect(v.why).toEqual([{ file: 'hook.test.mjs', test: HOOK_ERROR }]);
        expect(unit('assert.test.mjs', 'hook.test.mjs').verdict).toBe('inconclusive');
    });

    it('a deliberately skipped test is not red: every test passed or was skipped, so it survived', () => {
        const v = unit('pass.test.mjs');
        expect(v.verdict).toBe('survived');
        expect(v.red).toEqual([]);
    });

    it('a tsc error kills it, though every test passed', () => {
        const tsc = [
            { file: 'tsc', test: "src/x.ts(1,1): error TS2322: Type 'true' is not assignable to type 'false'." },
        ];
        const v = verdict(summarize(of('pass.test.mjs'), '/ROOT'), tsc, 'unit');
        expect(v.verdict).toBe('killed');
        expect(v.red).toEqual(tsc);
    });

    it('a run that wrote no report leaves it inconclusive', () => {
        const v = verdict(readReport(join(__dirname, 'no-such-report.json'), '/ROOT'), [], 'unit');
        expect(v.verdict).toBe('inconclusive');
        expect(v.why).toEqual([{ file: '(none)', test: 'vitest wrote no report: the run did not start' }]);
    });
});

describe('a contract run’s verdict', () => {
    const contract = (...files: string[]) => verdict(summarize(of(...files), '/ROOT'), [], 'contract');

    it('a failed assertion kills the mutation, with the assertion shown', () => {
        const v = contract('assert.test.mjs');
        expect(v.verdict).toBe('killed');
        expect(v.red).toEqual([{ file: 'assert.test.mjs', test: 'D > one', reason: ASSERTION }]);
    });

    it('a beforeEach that threw leaves it inconclusive, naming the error', () => {
        const v = contract('each.test.mjs');
        expect(v.verdict).toBe('inconclusive');
        expect(v.why).toEqual([
            { file: 'each.test.mjs', test: 'D > one', reason: 'Error: the forwarder refused the case setup' },
            { file: 'each.test.mjs', test: 'D > two', reason: 'Error: the forwarder refused the case setup' },
        ]);
    });

    it('a test that threw leaves it inconclusive, though another test failed an assertion', () => {
        expect(contract('throws.test.mjs').verdict).toBe('inconclusive');
        expect(contract('assert.test.mjs', 'throws.test.mjs').verdict).toBe('inconclusive');
        expect(contract('assert.test.mjs', 'each.test.mjs').verdict).toBe('inconclusive');
    });

    it('a beforeAll that threw leaves it inconclusive', () => {
        expect(contract('hook.test.mjs').verdict).toBe('inconclusive');
    });

    // A contract case waits on the clone with `until`; a wait that never holds is what the case
    // expected and did not see.
    it('a check that never holds fails as an assertion, so it can kill', async () => {
        const { until } = await import('../test-stubs/contract-fixture.js');
        const error = await until(() => false, 30, 10).then(
            () => null,
            (e: unknown) => e as Error
        );
        expect(error?.name).toBe('AssertionError');
        expect(error?.message).toContain('condition not met within 30ms');
    });
});
