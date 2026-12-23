/*
 * Vite build for the web apps. The app is Vite's mode: `--mode marlin` builds
 * apps/marlin; any other mode (development, production) is apps/generic.
 *
 * `npm run front` (`front:<app>`) serves apps/<app>/src with hot reload on
 * :8088. Every other request (/login, /command, /updatefw) goes to the bridge
 * simulator, config/server.js, on :8090, as if the page came from the board.
 * `npm run pack:<app>` produces ONE file, dist/<app>/index.html.gz: JS and CSS are inlined
 * into index.html (vite-plugin-singlefile), the HTML is minified and then
 * compressed with zopfli (standard gzip, smaller than zlib -9). The plain
 * index.html is removed.
 */
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { minify } from "html-minifier-terser";
import { defineConfig, Plugin } from "vite";
import { appOf, aliases, SCREEN_DIR } from "./paths.mts";
import { viteSingleFile } from "vite-plugin-singlefile";
// @ts-ignore: CommonJS module without type declarations
import zopfli from "@gfx/zopfli";

/** Requests Vite answers itself: the page, its modules and Vite's own URLs. */
function isVite(root: string, url: string): boolean {
    const p = decodeURIComponent(url.split("?")[0]);
    if (p === "/" || p === "/index.html" || p.startsWith("/@") || p.startsWith("/node_modules/")) return true;
    const file = root + p;
    return existsSync(file) && statSync(file).isFile();
}

function gzipPage(app: string, outDir: string): Plugin {
    return {
        name: "esp3d-gzip-page",
        apply: "build",
        enforce: "post",
        async closeBundle() {
            const file = `${outDir}/index.html`;
            const html = await minify(readFileSync(file, "utf8"), {
                collapseWhitespace: true,
                removeComments: true,
                minifyCSS: false, // already minified by Vite
                minifyJS: false,
            });
            const gz: Uint8Array = await new Promise((resolve, reject) =>
                zopfli.gzip(Buffer.from(html), { numiterations: 50 }, (err: Error | null, out: Uint8Array) => (err ? reject(err) : resolve(out)))
            );
            writeFileSync(`${file}.gz`, gz);
            rmSync(file);
            console.log(`dist/${app}/index.html.gz  ${gz.length} bytes (html ${Buffer.byteLength(html)} bytes)`);
        },
    };
}

export default defineConfig(({ mode }) => {
    const app = appOf(mode);
    const root = `${SCREEN_DIR}/apps/${app}/src`;
    const outDir = `${SCREEN_DIR}/dist/${app}`;
    return {
        root,
        resolve: { alias: aliases },
        // JSX is compiled by Vite itself from tsconfig.json (react-jsx with
        // jsxImportSource "preact"); no Babel or @preact/preset-vite needed.
        plugins: [viteSingleFile({ removeViteModuleLoader: true }), gzipPage(app, outDir)],
        server: {
            port: 8088,
            open: true,
            // apps import generic's sources from outside their root
            fs: { allow: [SCREEN_DIR] },
            // Everything that is not Vite's goes to the ESP3D simulator.
            proxy: {
                "^/.+": {
                    target: "http://localhost:8090",
                    bypass: (req) => (isVite(root, req.url ?? "/") ? req.url : undefined),
                },
            },
        },
        build: {
            outDir,
            emptyOutDir: true,
            target: "es2020",
            reportCompressedSize: false,
        },
    };
});
