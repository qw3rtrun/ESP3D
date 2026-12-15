/// <reference types="vite/client" />
/*
 * Firmware update of the ESP3D board, through the firmware's `/updatefw`
 * endpoint (http/handlers/upload-updatefw.cpp, handle-updatefw.cpp): the same
 * API the fallback page in ../embedded uses. Needs WEB_UPDATE_FEATURE and,
 * with authentication on, an admin login.
 *
 * On success the board answers {"status":"ok"} and restarts about a second
 * later; the page can reload once it is back (the embedded page waits 40 s).
 */
import { postForm, uploadForm } from "./upload";

/** Seconds to wait for the board to restart before reloading the page. */
export const RESTART_SECONDS = 40;

export interface EspFirmware {
    /** Resolves with the firmware's status: "ok", "error", "canceled", "no file". */
    update(file: File, onProgress: (pct: number) => void): Promise<string>;
    /** Reloads the page once the board is back. */
    reload(): void;
}

export class HttpEspFirmware implements EspFirmware {
    constructor(private readonly endpoint = "/updatefw") {}

    async update(file: File, onProgress: (pct: number) => void) {
        const answer = await postForm<{ status: string }>(this.endpoint, uploadForm("/", "/", [file]), onProgress);
        return answer.status;
    }

    reload() {
        location.reload();
    }
}

/** Sends in ten steps of 300 ms; an empty file fails like a broken one. */
export class MockEspFirmware implements EspFirmware {
    update(file: File, onProgress: (pct: number) => void): Promise<string> {
        return new Promise((resolve) => {
            let pct = 0;
            const step = () => {
                pct += 10;
                onProgress(pct);
                if (pct < 100) return void setTimeout(step, 300);
                resolve(file.size > 0 ? "ok" : "error");
            };
            setTimeout(step, 300);
        });
    }

    reload() {
        location.reload();
    }
}

export const espFirmware: EspFirmware = import.meta.env.PROD ? new HttpEspFirmware() : new MockEspFirmware();
