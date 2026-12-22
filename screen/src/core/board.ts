/*
 * The bridge board, through [ESPxxx] commands on /command (espcmd.ts):
 *   [ESP800]      what it is: version, hostname, ports, UART client
 *   [ESP400]      its settings (core/commands/ESP400.cpp)
 *   [ESP401]      writes one setting
 *   [ESP410]      Wi-Fi scan
 *   [ESP420]      status
 *   [ESP444]RESTART
 * Screens read the model and re-render on change (subscribe).
 */
import { AuthError } from "./espauth";
import { espCommands } from "./espcmd";

export interface BoardInfo {
    version: string;
    hostname: string;
    /** "STA", "AP", "Setup", "none" ... as [ESP800] says it */
    wifiMode: string;
    /** first start: setup is not marked done yet ([ESP800]setup=1) */
    setup: boolean;
    /** the firmware asks for a login */
    authentication: boolean;
    telnetPort: number;
    webSocketPort: number;
    /** who has the UART: "none", "telnet", "websocket" */
    uartClient: string;
    webUpdate: boolean;
}

export type SettingType = "B" | "I" | "A" | "S";

export interface SettingOption {
    label: string;
    value: string;
}

export interface Setting {
    /** ESP400's "F": "network/sta", "uart/uart", ... */
    group: string;
    /** EEPROM position, what [ESP401] P= takes */
    id: number;
    type: SettingType;
    value: string;
    /** ESP400's "H": the firmware's short name, "SSID", "port", ... */
    name: string;
    /** the board must restart for the change to apply */
    restart: boolean;
    options?: SettingOption[];
    /** S: max length; I: max value */
    max?: number;
    /** S: min length; I: min value */
    min?: number;
    /** S: also allowed length (0 for an empty password) */
    min2?: number;
}

/** What [ESP400] shows instead of a password. */
export const HIDDEN_PASSWORD = "********";

export interface Network {
    ssid: string;
    /** 0..100 */
    signal: number;
    secure: boolean;
}

export interface StatusItem {
    id: string;
    value: string;
}

/** A command the board answered with status "error". */
export class CommandError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CommandError";
    }
}

interface JsonAnswer<T> {
    cmd: string;
    status: "ok" | "error";
    data: T;
}

/** Sends a command and returns the data of its JSON answer; throws CommandError on "error". */
export async function command<T>(cmd: string): Promise<T> {
    const text = await espCommands.send(cmd);
    let answer: JsonAnswer<T>;
    try {
        answer = JSON.parse(text) as JsonAnswer<T>;
    } catch {
        throw new Error(`Bad answer to ${cmd}`);
    }
    if (answer.status !== "ok") {
        const data = answer.data as unknown;
        if (typeof data === "string" && /authentication/i.test(data)) throw new AuthError();
        // [ESP401] answers {"error": "...", "position": "..."}
        const reason = typeof data === "string" ? data : (data as { error?: unknown } | null)?.error;
        throw new CommandError(typeof reason === "string" ? reason : `${cmd} failed`);
    }
    return answer.data;
}

/** A parameter value for get_param: spaces and backslashes are escaped. */
export function escapeParam(v: string): string {
    return v.replace(/\\/g, "\\\\").replace(/ /g, "\\ ");
}

const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));

interface RawSetting {
    F: string;
    P: string;
    T: SettingType;
    V: string;
    H: string;
    R?: string;
    O?: Array<Record<string, string>>;
    S?: string;
    M?: string;
    MS?: string;
}

export function parseSetting(r: RawSetting): Setting {
    return {
        group: r.F,
        id: Number(r.P),
        type: r.T,
        value: r.V,
        name: r.H,
        restart: r.R === "1",
        options: r.O?.map((o) => {
            const [label, value] = Object.entries(o)[0];
            return { label, value };
        }),
        max: num(r.S),
        min: num(r.M),
        min2: num(r.MS),
    };
}

/** Why a value cannot be written, or "" if it can. */
export function invalid(s: Setting, v: string): string {
    if (s.options) return s.options.some((o) => o.value === v) ? "" : "Pick a value";
    switch (s.type) {
        case "A":
            return /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(v) ? "" : "Not an IP address";
        case "B":
        case "I": {
            if (!/^\d+$/.test(v)) return "Not a number";
            const n = Number(v);
            if (s.min !== undefined && n < s.min) return `At least ${s.min}`;
            if (s.max !== undefined && n > s.max) return `At most ${s.max}`;
            return "";
        }
        default: {
            const n = v.length;
            if (s.max !== undefined && n > s.max) return `At most ${s.max} characters`;
            if (s.min !== undefined && n < s.min && n !== s.min2) return `At least ${s.min} characters`;
            return "";
        }
    }
}

export const INFO_UNKNOWN: BoardInfo = {
    version: "",
    hostname: "",
    wifiMode: "",
    setup: false,
    authentication: false,
    telnetPort: 0,
    webSocketPort: 0,
    uartClient: "none",
    webUpdate: false,
};

export class Board {
    info: BoardInfo = { ...INFO_UNKNOWN };
    /** null until loaded */
    settings: Setting[] | null = null;
    status: StatusItem[] | null = null;
    /** the last load failed: "" or why */
    error = "";
    private listeners = new Set<() => void>();

    subscribe(fn: () => void): () => void {
        this.listeners.add(fn);
        return () => void this.listeners.delete(fn);
    }

    protected changed() {
        this.listeners.forEach((fn) => fn());
    }

    private async guard(fn: () => Promise<void>) {
        try {
            await fn();
            this.error = "";
        } catch (e) {
            this.error = e instanceof AuthError ? "login" : (e as Error).message;
        }
        this.changed();
    }

    loadInfo(): Promise<void> {
        return this.guard(async () => {
            const d = await command<Record<string, string>>("[ESP800]");
            this.info = {
                version: d.FWVersion ?? "",
                hostname: d.Hostname ?? "",
                wifiMode: d.WiFiMode ?? "",
                setup: d.Setup === "Enabled",
                authentication: d.Authentication === "Enabled",
                telnetPort: Number(d.TelnetPort) || 0,
                webSocketPort: Number(d.WebSocketPort) || 0,
                uartClient: d.UARTClient || "none",
                webUpdate: d.WebUpdate === "Enabled",
            };
        });
    }

    /** Marks the first setup done: Home stops showing the setup note. */
    finishSetup(): Promise<void> {
        return this.guard(async () => {
            await command("[ESP800]setup=1");
            this.info = { ...this.info, setup: false };
        });
    }

    loadSettings(): Promise<void> {
        return this.guard(async () => {
            this.settings = (await command<RawSetting[]>("[ESP400]")).map(parseSetting);
        });
    }

    loadStatus(): Promise<void> {
        return this.guard(async () => {
            this.status = await command<StatusItem[]>("[ESP420]");
        });
    }

    setting(group: string, name: string): Setting | undefined {
        return this.settings?.find((s) => s.group === group && s.name === name);
    }

    /** Writes one setting; throws on refusal. Updates the model on success. */
    async write(s: Setting, value: string): Promise<void> {
        await command<string>(`[ESP401]P=${s.id} T=${s.type} V=${escapeParam(value)}`);
        const kept = this.settings?.find((x) => x.id === s.id);
        if (kept) kept.value = kept.name.endsWith("pwd") ? HIDDEN_PASSWORD : value;
        this.changed();
    }

    async scan(): Promise<Network[]> {
        const list = await command<Array<{ SSID: string; SIGNAL: string; IS_PROTECTED: string }>>("[ESP410]");
        const best = new Map<string, Network>();
        for (const n of list) {
            const net = { ssid: n.SSID, signal: Number(n.SIGNAL) || 0, secure: n.IS_PROTECTED === "1" };
            if (net.ssid && (best.get(net.ssid)?.signal ?? -1) < net.signal) best.set(net.ssid, net);
        }
        return [...best.values()].sort((a, b) => b.signal - a.signal);
    }

    /** The board answers, then restarts about a second later. */
    async restart(): Promise<void> {
        await command<string>("[ESP444]RESTART");
    }
}

export let board = new Board();

/** Swap the model, e.g. a fresh one between tests. */
export function setBoard(b: Board) {
    board = b;
}
