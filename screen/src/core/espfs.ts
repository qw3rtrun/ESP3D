/*
 * Files on the ESP3D board's flash filesystem, through the firmware's `/files`
 * endpoint (http/handlers/handle-files.cpp, upload-files.cpp): the same API
 * the fallback page in ../embedded uses.
 *
 * The page talks to the board that serves it; in development that is the ESP3D
 * simulator, config/server.js. Tests swap in an in-memory mock (setEspFs).
 */

import { AuthError } from "./espauth";
import { postForm, uploadForm } from "./upload";

/** One entry of a listing. `size` is preformatted ("1.20 KB"), "-1" for a folder. */
export interface EspFile {
    name: string;
    size: string;
    time?: string;
}

/** The firmware's answer to every /files request. */
export interface EspListing {
    files: EspFile[];
    /** Folder listed, with a trailing "/" */
    path: string;
    /** Percent used, as a string */
    occupation: string;
    /** "ok", or what the action did ("a.txt deleted") or why it failed */
    status: string;
    total: string;
    used: string;
}

export interface EspFs {
    list(path: string): Promise<EspListing>;
    remove(path: string, name: string, folder: boolean): Promise<EspListing>;
    mkdir(path: string, name: string): Promise<EspListing>;
    /** onProgress gets 0..100 while the files are sent. */
    upload(path: string, files: File[], onProgress: (pct: number) => void): Promise<EspListing>;
}

export const isFolder = (f: EspFile) => f.size === "-1";

/** "/" + "www" -> "/www"; "/www" + "a.txt" -> "/www/a.txt" */
export function joinPath(path: string, name: string): string {
    return (path.endsWith("/") ? path : path + "/") + name;
}

/** "/www/img" -> "/www"; "/www" -> "/" */
export function parentPath(path: string): string {
    const p = path.replace(/\/+$/, "");
    const i = p.lastIndexOf("/");
    return i <= 0 ? "/" : p.slice(0, i);
}

/** Like esp3d_string::formatBytes. */
export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Names sorted like the embedded page: folders first, then case-insensitive. */
export function sortFiles(files: EspFile[]): EspFile[] {
    return [...files].sort((a, b) => Number(isFolder(b)) - Number(isFolder(a)) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// ------------------------------------------------------------------ HTTP

export class HttpEspFs implements EspFs {
    constructor(private readonly endpoint = "/files") {}

    private async get(params: Record<string, string>): Promise<EspListing> {
        const res = await fetch(`${this.endpoint}?${new URLSearchParams(params)}`);
        if (res.status === 401) throw new AuthError();
        if (!res.ok) throw new Error(`The board answered ${res.status}`);
        return (await res.json()) as EspListing;
    }

    list(path: string) {
        return this.get({ action: "list", filename: "all", path });
    }

    remove(path: string, name: string, folder: boolean) {
        return this.get({ action: folder ? "deletedir" : "delete", filename: name, path });
    }

    mkdir(path: string, name: string) {
        return this.get({ action: "createdir", filename: name, path });
    }

    upload(path: string, files: File[], onProgress: (pct: number) => void): Promise<EspListing> {
        return postForm<EspListing>(this.endpoint, uploadForm(path, joinPath(path, ""), files), onProgress);
    }
}

export let espFs: EspFs = new HttpEspFs();

/** Swap the client, e.g. for an in-memory one in tests. */
export function setEspFs(fs: EspFs) {
    espFs = fs;
}
