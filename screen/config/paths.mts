/*
 * Paths shared by the Vite and Vitest configs: the screen folder, the apps,
 * and the @generic alias through which the other apps import generic's code.
 */
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const SCREEN_DIR = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
export const BASE_APP = "generic";

/** Every folder of apps/ with a page. */
export const APPS = readdirSync(`${SCREEN_DIR}/apps`).filter((a) => existsSync(`${SCREEN_DIR}/apps/${a}/src/index.html`));

/** Vite's mode as an app: its name, or generic for development / production. */
export function appOf(mode: string): string {
    return APPS.includes(mode) ? mode : BASE_APP;
}

export const aliases = { "@generic": `${SCREEN_DIR}/apps/${BASE_APP}/src` };
