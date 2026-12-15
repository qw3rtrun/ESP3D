/*
 * In-memory stand-ins for the ESP3D board, used by the tests. They answer like
 * the firmware (and like config/server.js, the simulator used by `npm run dev`).
 */
import { Account, AuthError, EspAuth, Level, Session } from "../src/core/espauth";
import { EspFile, EspFs, EspListing, formatBytes, joinPath } from "../src/core/espfs";
import { EspCommands } from "../src/core/espcmd";
import { EspFirmware } from "../src/core/espfw";

// ------------------------------------------------------------- files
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

// ---------------------------------------------------------- firmware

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

// ------------------------------------------------------------- login

/** Authentication on, ESP3D's default passwords. */
export class MockEspAuth implements EspAuth {
    passwords: Record<Account, string> = { admin: "admin", user: "user" };
    level: Level = "guest";

    async check(): Promise<Session> {
        return { level: this.level, required: true };
    }

    async login(account: Account, password: string): Promise<Session> {
        if (this.passwords[account] !== password) throw new AuthError("Wrong password");
        this.level = account;
        return this.check();
    }

    async logout(): Promise<Session> {
        this.level = "guest";
        return this.check();
    }
}

// ---------------------------------------------------------- commands

/** A few [ESPxxx] commands, answered like the firmware (and config/server.js). */
export class MockEspCommands implements EspCommands {
    sent: string[] = [];

    async send(cmd: string): Promise<string> {
        this.sent.push(cmd);
        const m = /^\[ESP(\d*)\](.*)$/.exec(cmd.trim());
        if (!m) return "ESP3D says: command forwarded";
        const json = /(^|\s)json(=(yes|true|1))?(\s|$)/i.test(m[2]);
        switch (Number(m[1] || 0)) {
            case 0:
                return "[List of ESP3D commands]\n[ESP] (id) - display this help\n[ESP111](OUTPUT=PRINT)(ALL) display current IP and network informations\nok\n";
            case 111:
                return json ? '{"cmd":"111","status":"ok","data":"192.168.1.57"}' : "192.168.1.57\n";
            default:
                return json ? `{"cmd":"${m[1]}","status":"error","data":"Invalid Command"}` : `Invalid Command: [ESP${m[1]}]\n`;
        }
    }
}

// ----------------------------------------------------------- socket

/**
 * Stand-in for the browser's WebSocket, installed as the global one by
 * test/setup.ts. Tests play the board: receive() delivers a TEXT frame, drop()
 * closes the connection from the board's side; sent holds what the page sent.
 */
export class FakeSocket {
    static all: FakeSocket[] = [];
    static last(): FakeSocket {
        const ws = FakeSocket.all[FakeSocket.all.length - 1];
        if (!ws) throw new Error("no socket opened");
        return ws;
    }

    sent: string[] = [];
    closed = false;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: ((e: object) => void) | null = null;

    constructor(readonly url: string) {
        FakeSocket.all.push(this);
    }

    send(data: string) {
        this.sent.push(data);
    }

    close() {
        this.closed = true;
    }

    receive(data: unknown) {
        this.onmessage?.({ data });
    }

    drop() {
        this.closed = true;
        this.onclose?.({});
    }
}
