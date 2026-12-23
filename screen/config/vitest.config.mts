/*
 * Unit and component tests: `npm test` (watch: `npm run test:watch`,
 * coverage: `npm run coverage`). JSX comes from tsconfig.json, like the build.
 *
 * One project per app, its tests (apps/<app>/test) in happy-dom with fake
 * timers and a fake WebSocket (its test/setup.ts); "simboard", the simulated
 * firmware (config/simboard.js, test/simboard.test.ts) with generic's setup;
 * "simulator", the bridge simulator (config/server.js) in Node on real
 * sockets and timers.
 */
import { defineConfig } from "vitest/config";
import { aliases, APPS, BASE_APP, SCREEN_DIR } from "./paths.mts";

const app = (name: string) => ({
    extends: true as const,
    test: {
        name,
        environment: "happy-dom" as const,
        include: [`apps/${name}/test/**/*.test.{ts,tsx}`],
        setupFiles: [`apps/${name}/test/setup.ts`],
    },
});

export default defineConfig({
    root: SCREEN_DIR,
    resolve: { alias: aliases },
    test: {
        projects: [
            ...APPS.map(app),
            {
                extends: true,
                test: {
                    name: "simboard",
                    environment: "happy-dom",
                    include: ["test/simboard.test.ts"],
                    setupFiles: [`apps/${BASE_APP}/test/setup.ts`],
                },
            },
            {
                extends: true,
                test: {
                    name: "simulator",
                    environment: "node",
                    include: ["test/server.test.ts", "test/marlin.test.ts"],
                },
            },
        ],
        coverage: {
            provider: "v8",
            include: ["apps/*/src/**/*.{ts,tsx}"],
            exclude: ["apps/*/src/index.tsx"],
            reporter: ["text-summary", "text", "html", "json-summary"],
            reportsDirectory: "coverage",
        },
    },
});
