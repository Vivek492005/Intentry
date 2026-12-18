import { defineConfig } from "vitest/config";
// Many tests build real git repositories and run git or node as child processes. Alone they take 3 to 6 seconds;
// with the whole suite in parallel on Windows, where starting a process is slow, they run about 4 times slower.
// These limits only catch a test that hangs; they are not performance checks. Hooks get the same limit as tests,
// because setup hooks (beforeEach) build the git history.
export default defineConfig({ test: { include: ["test/**/*.test.ts"], testTimeout: 60000, hookTimeout: 60000 } });
