/*
 * Firmware update through the firmware's `/updatefw` endpoint
 * (http/handlers/upload-updatefw.cpp, handle-updatefw.cpp). Needs an admin
 * login when authentication is on.
 *
 * On success the board answers {"status":"ok"} and restarts about a second
 * later; the page reloads once it is back.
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

export let espFirmware: EspFirmware = new HttpEspFirmware();

/** Swap the client, e.g. for a mock in tests. */
export function setEspFirmware(fw: EspFirmware) {
    espFirmware = fw;
}
