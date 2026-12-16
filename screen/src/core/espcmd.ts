/*
 * ESP3D commands ([ESPxxx]) through the firmware's `/command` endpoint
 * (http/handlers/handle-command.cpp). The board answers in JSON. Anything
 * else is refused (HTTP 400): the UART belongs to the bridge client. Guests
 * are refused (HTTP 401).
 */
import { AuthError } from "./espauth";

export interface EspCommands {
    /** Resolves with the board's answer. */
    send(cmd: string): Promise<string>;
}

export class HttpEspCommands implements EspCommands {
    constructor(private readonly endpoint = "/command") {}

    async send(cmd: string): Promise<string> {
        const res = await fetch(`${this.endpoint}?${new URLSearchParams({ cmd })}`);
        if (res.status === 401) throw new AuthError();
        if (res.status === 400) throw new Error((await res.text()).trim() || "Refused");
        if (!res.ok) throw new Error(`The board answered ${res.status}`);
        return res.text();
    }
}

export let espCommands: EspCommands = new HttpEspCommands();

/** Swap the client, e.g. for a mock in tests. */
export function setEspCommands(c: EspCommands) {
    espCommands = c;
}

/**
 * An answer for reading: its data, a string as it is, the [ESP] help and
 * {id, value} lists ([ESP420]) as lines, anything else pretty-printed.
 * error: the board answered "status":"error".
 */
export function formatAnswer(text: string): { text: string; error: boolean } {
    let answer: { status?: string; data?: unknown };
    try {
        answer = JSON.parse(text);
    } catch {
        return { text: text.replace(/\n+$/, ""), error: false };
    }
    const error = answer.status === "error";
    const data = answer.data;
    if (typeof data === "string") return { text: data, error };
    if (Array.isArray(data) && data.every((d) => d && typeof d === "object" && ("help" in d || ("id" in d && "value" in d)))) {
        return { text: data.map((d) => ("help" in d ? d.help : `${d.id}: ${d.value}`)).join("\n"), error };
    }
    return { text: JSON.stringify(data === undefined ? answer : data, null, 2), error };
}

// ---------------------------------------------------------- terminal log

export type TermKind = "cmd" | "ok" | "warn";

export interface TermLine {
    text: string;
    kind: TermKind;
}

/** Lines kept. */
export const TERM_LINES = 300;

/** The terminal's log: kept while the app runs, so it survives leaving the screen. */
export const terminal = { lines: [] as TermLine[] };

export function addTermLines(text: string, kind: TermKind) {
    for (const line of text.split("\n")) terminal.lines.push({ text: line, kind });
    terminal.lines.splice(0, Math.max(0, terminal.lines.length - TERM_LINES));
}

export function clearTerminal() {
    terminal.lines = [];
}
