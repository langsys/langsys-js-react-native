export interface Entry {
    file: string;
    test: string;
    /** For a failed test, the first line of its error. */
    reason?: string;
}

export interface Run {
    ran: number;
    notPassed: Entry[];
    broken: Entry[];
    failed: Entry[];
    files: Set<string>;
}

export interface Verdict {
    verdict: 'killed' | 'survived' | 'inconclusive';
    red: Entry[];
    why?: Entry[];
}

export function summarize(report: unknown, root: string): Run;
export function readReport(path: string, root: string): Run;
export function verdict(run: Run, tscErrors: Entry[], project: 'unit' | 'contract'): Verdict;
