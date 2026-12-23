/*
 * In-memory stand-ins for the board, used by the tests. Commands are answered
 * by the same simulated firmware as `npm run dev` (config/simboard.js).
 */
import { Account, AuthError, EspAuth, Level, Session } from "../src/core/espauth";
import { EspCommands } from "../src/core/espcmd";
import { EspFirmware } from "../src/core/espfw";
// @ts-expect-error: CommonJS module without type declarations
import { SimBoard as SimBoardJs } from "../../../config/simboard.js";

export interface SimSetting {
    F: string;
    P: number;
    T: string;
    V: string;
    H: string;
}

/** What the tests use of config/simboard.js. */
export interface SimBoard {
    settings: SimSetting[];
    /** [ESP800]setup=1 was sent; the tests start with a board set up */
    setupDone: boolean;
    uartOn: boolean;
    accounts: Record<Account, string>;
    counters: { toUart: number; fromUart: number };
    /** what runs: from the settings at boot, until the next restart */
    running: { wifi: "sta" | "ap" | ""; telnet: number; websocket: number };
    value(group: string, name: string): string;
    setting(group: string, name: string): SimSetting;
    /** the board restarts: the running state from the settings */
    boot(): void;
    /** [ESP110], [ESP115]: the network and its bridges restarted or stopped */
    onNetwork: () => void;
    run(line: string, level: Level, ctx?: { logout?: () => void }): string | { code: number; text: string } | null;
}

/** A simulated board, already set up unless opts.firstStart. */
export function newSimBoard(
    opts: { owner?: () => { kind: string; ip: string } | null; onRestart?: () => void; onClose?: (kind: string) => void; firstStart?: boolean } = {}
): SimBoard {
    const sim: SimBoard = new SimBoardJs({
        bridge: () => ({ owner: opts.owner?.() ?? null }),
        onRestart: () => {
            opts.onRestart?.();
            sim.boot();
        },
        onClose: opts.onClose,
        // the tests' board takes updates; the dev simulator's does not
        webUpdate: true,
    });
    sim.setupDone = !opts.firstStart;
    return sim;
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

/**
 * /command answered by the simulated firmware, at a login level: admin unless
 * a test says otherwise (the page's own session is MockEspAuth's).
 */
export class MockEspCommands implements EspCommands {
    sent: string[] = [];
    level: Level = "admin";

    constructor(readonly sim: SimBoard = newSimBoard()) {}

    async send(cmd: string): Promise<string> {
        this.sent.push(cmd);
        if (this.level === "guest") throw new AuthError();
        const answer = this.sim.run(cmd, this.level);
        if (answer === null) throw new Error("error: only [ESPxxx] commands are accepted");
        if (typeof answer !== "string") {
            if (answer.code === 401) throw new AuthError();
            throw new Error(`The board answered ${answer.code}`);
        }
        return answer;
    }
}

// ----------------------------------------------------------- socket

/**
 * Stand-in for the browser's WebSocket, installed as the global one by
 * test/setup.ts. Tests play the board: accept() opens it, receive() delivers a
 * frame (a string is a text frame, bytes a binary one), drop() closes it from
 * the board's side; sent holds what the page sent.
 */
export class FakeSocket {
    static all: FakeSocket[] = [];
    static last(): FakeSocket {
        const ws = FakeSocket.all[FakeSocket.all.length - 1];
        if (!ws) throw new Error("no socket opened");
        return ws;
    }

    binaryType = "blob";
    sent: Uint8Array[] = [];
    closed = false;
    onopen: ((e: object) => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: ((e: object) => void) | null = null;

    constructor(readonly url: string) {
        FakeSocket.all.push(this);
    }

    send(data: Uint8Array) {
        this.sent.push(data);
    }

    close() {
        this.closed = true;
    }

    accept() {
        this.onopen?.({});
    }

    receive(data: string | Uint8Array) {
        this.onmessage?.({ data: typeof data === "string" ? data : data.slice().buffer });
    }

    drop() {
        this.closed = true;
        this.onclose?.({});
    }

    /** What was sent, as text. */
    text(): string[] {
        return this.sent.map((b) => new TextDecoder().decode(b));
    }
}
