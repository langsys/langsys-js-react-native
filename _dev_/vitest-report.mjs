/**
 * Reading a vitest JSON report for `mutations.mjs`: what a baseline needs to be green, and what a
 * mutated run says about the mutation.
 *
 * A file that failed to load, or whose `beforeAll` threw, ran none of its tests (vitest marks them
 * skipped), so it says nothing about the mutation; such a run, or one that wrote no report, is
 * inconclusive. Otherwise a `tsc` error kills the mutation, and so does a failed test, by project:
 *
 * - unit: any failed test. The project runs in-process on the worktree its baseline passed on, so
 *   what changed between the two runs is the mutation.
 * - contract: a failed assertion only. The run reaches the clone through the forwarder, either of
 *   which can fail on its own, and vitest reports a `beforeEach` or `afterEach` that threw as a
 *   failed test, so a test that threw anything but an assertion leaves the run inconclusive.
 */
import { existsSync, readFileSync } from 'node:fs';

/** The innermost describe and the test, which together name it within its file. */
const nameOf = (a) => [...a.ancestorTitles.slice(-1), a.title].join(' > ');

/** A failure vitest's `expect` (or `assert`) raised, as its report's first line shows it. */
const isAssertion = (reason) => /^AssertionError\b/.test(reason);

/**
 * A parsed vitest JSON report: how many tests it holds; `notPassed`, everything a green baseline
 * may not hold (a broken file, a failed test, a skipped one); `broken`, each file that failed
 * without a test of its own failing, with its error; `failed`, each test that ran and failed, with
 * the first line of its error as `reason`; and the files it ran.
 */
export function summarize(report, root) {
    const notPassed = [];
    const broken = [];
    const failed = [];
    const files = new Set();
    for (const file of report.testResults) {
        const rel = file.name.slice(root.length + 1);
        files.add(rel);
        if (file.status !== 'passed' && !file.assertionResults.some((a) => a.status === 'failed')) {
            const entry = { file: rel, test: (file.message || `the file ${file.status}`).split('\n')[0] };
            broken.push(entry);
            notPassed.push(entry);
        }
        for (const a of file.assertionResults) {
            if (a.status === 'passed') continue;
            notPassed.push({ file: rel, test: nameOf(a) });
            if (a.status === 'failed') {
                const reason = (a.failureMessages?.[0] ?? '').split('\n')[0];
                failed.push({ file: rel, test: nameOf(a), reason });
            }
        }
    }
    return { ran: report.numTotalTests, notPassed, broken, failed, files };
}

/** The report at `path`, or, when vitest wrote none, a run that did not start. */
export function readReport(path, root) {
    if (!existsSync(path)) {
        const none = [{ file: '(none)', test: 'vitest wrote no report: the run did not start' }];
        return { ran: 0, notPassed: none, broken: none, failed: [], files: new Set() };
    }
    return summarize(JSON.parse(readFileSync(path, 'utf8')), root);
}

/** What a mutated run of `project` says about its mutation, given the run and any `tsc` errors. */
export function verdict(run, tscErrors, project) {
    if (run.broken.length) return { verdict: 'inconclusive', red: [], why: run.broken };
    if (project === 'contract') {
        const thrown = run.failed.filter((f) => !isAssertion(f.reason));
        if (thrown.length) return { verdict: 'inconclusive', red: [], why: thrown };
    }
    const red = [...run.failed, ...tscErrors];
    return { verdict: red.length ? 'killed' : 'survived', red };
}
