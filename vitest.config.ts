// One test-runner setting worth having on a shared box: cap the workers so a suite cannot take all the memory.
// The cap is a variable, not a constant — set MAX_WORKERS to change it. minThreads is pinned to 1 because the runner
// errors out when minThreads is larger than the cap (vitest 2, 16-core machine, --maxWorkers=2).
import { defineConfig } from "vitest/config";

const maxWorkers = Math.max(1, Number(process.env.MAX_WORKERS ?? 2));

export default defineConfig({
  test: {
    pool: "forks",
    poolOptions: { forks: { minThreads: 1, maxThreads: maxWorkers } },
  },
});
