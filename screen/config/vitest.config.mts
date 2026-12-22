/*
 * Unit and component tests: `npm test` (watch: `npm run test:watch`,
 * coverage: `npm run coverage`). JSX comes from tsconfig.json, like the build.
 *
 * Two projects: "app", the page's tests in happy-dom with fake timers and a
 * fake WebSocket (test/setup.ts); "simulator", the bridge simulator
 * (config/server.js) in Node on real sockets and timers.
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const SIMULATOR_TESTS = ["test/server.test.ts"];

export default defineConfig({
    root: fileURLToPath(new URL("..", import.meta.url)),
    test: {
        projects: [
            {
                extends: true,
                test: {
                    name: "app",
                    environment: "happy-dom",
                    include: ["test/**/*.test.{ts,tsx}"],
                    exclude: SIMULATOR_TESTS,
                    setupFiles: ["test/setup.ts"],
                },
            },
            {
                extends: true,
                test: {
                    name: "simulator",
                    environment: "node",
                    include: SIMULATOR_TESTS,
                },
            },
        ],
        coverage: {
            provider: "v8",
            include: ["src/**/*.{ts,tsx}"],
            exclude: ["src/index.tsx"],
            reporter: ["text-summary", "text", "html", "json-summary"],
            reportsDirectory: "coverage",
        },
    },
});
