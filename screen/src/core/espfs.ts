/// <reference types="vite/client" />
/*
 * Files on the ESP3D board's flash filesystem, through the firmware's `/files`
 * endpoint (http/handlers/handle-files.cpp, upload-files.cpp): the same API
 * the fallback page in ../embedded uses.
 *
 * The production build talks to the board that serves the page. The dev
 * server and the tests use an in-memory mock that answers like the firmware.
 */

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
        const dir = joinPath(path, "");
        const form = new FormData();
        form.append("path", path);
        for (const f of files) {
            // The size goes first so the firmware can check the upload is complete.
            form.append(`${dir}${f.name}S`, String(f.size));
            form.append("myfiles", f, dir + f.name);
        }
        // fetch() cannot report upload progress.
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", this.endpoint);
            xhr.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
            xhr.onload = () => {
                if (xhr.status !== 200) return reject(new Error(`Upload failed (${xhr.status})`));
                try {
                    resolve(JSON.parse(xhr.responseText) as EspListing);
                } catch {
                    reject(new Error("Upload failed: bad answer"));
                }
            };
            xhr.onerror = () => reject(new Error("Upload failed"));
            xhr.send(form);
        });
    }
}

// ------------------------------------------------------------------ mock

interface Node {
    /** bytes; absent for a folder */
    size?: number;
    children?: Map<string, Node>;
}

const file = (size: number): Node => ({ size });
const dir = (entries: Array<[string, Node]> = []): Node => ({ children: new Map(entries) });

/** In-memory flash filesystem answering like the firmware. */
export class MockEspFs implements EspFs {
    readonly total = 1_441_792; // 1.38 MB: a 1.5 MB LittleFS partition
    root = dir([
        ["index.html.gz", file(118_420)],
        ["favicon.ico", file(1_150)],
        ["preferences.json", file(2_310)],
        ["macros", dir([["home_all.gco", file(64)], ["level_bed.gco", file(212)]])],
        ["www", dir([["logo.png", file(9_870)]])],
    ]);

    private folderAt(path: string): Node | undefined {
        let n: Node | undefined = this.root;
        for (const part of path.split("/").filter(Boolean)) n = n?.children?.get(part);
        return n?.children ? n : undefined;
    }

    private usedBytes(n: Node = this.root): number {
        if (!n.children) return n.size ?? 0;
        let sum = 0;
        n.children.forEach((c) => (sum += this.usedBytes(c)));
        return sum;
    }

    private answer(path: string, status = "ok"): EspListing {
        const p = joinPath(path.trim().replace(/\/\/+/g, "/"), "");
        const folder = this.folderAt(p);
        const files: EspFile[] = [];
        folder?.children!.forEach((n, name) => files.push({ name, size: n.children ? "-1" : formatBytes(n.size ?? 0) }));
        if (!folder) status = `${p} does not exists!`;
        const used = this.usedBytes();
        return {
            files,
            path: p,
            occupation: String(Math.round((100 * used) / this.total)),
            status,
            total: formatBytes(this.total),
            used: formatBytes(used),
        };
    }

    async list(path: string) {
        return this.answer(path);
    }

    async remove(path: string, name: string, folder: boolean) {
        const kids = this.folderAt(path)?.children;
        const n = kids?.get(name);
        if (!n || !!n.children !== folder) return this.answer(path, `${name} does not exists!`);
        kids!.delete(name);
        return this.answer(path, `${name} deleted`);
    }

    async mkdir(path: string, name: string) {
        const kids = this.folderAt(path)?.children;
        if (!kids) return this.answer(path); // "... does not exists!"
        if (kids.has(name)) return this.answer(path, `${name} already exists!`);
        kids.set(name, dir());
        return this.answer(path, `${name} created`);
    }

    /** Sends in four steps of 250 ms, like a slow link. */
    upload(path: string, files: File[], onProgress: (pct: number) => void): Promise<EspListing> {
        return new Promise((resolve) => {
            let pct = 0;
            const step = () => {
                pct += 25;
                onProgress(pct);
                if (pct < 100) return void setTimeout(step, 250);
                const kids = this.folderAt(path)?.children;
                const size = files.reduce((s, f) => s + f.size, 0);
                if (!kids || this.usedBytes() + size > this.total) return resolve(this.answer(path, "Upload failed"));
                files.forEach((f) => kids.set(f.name, file(f.size)));
                resolve(this.answer(path));
            };
            setTimeout(step, 250);
        });
    }
}

export const espFs: EspFs = import.meta.env.PROD ? new HttpEspFs() : new MockEspFs();
