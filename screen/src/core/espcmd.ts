/*
 * ESP3D commands ([ESPxxx]) through the firmware's `/command` endpoint
 * (http/handlers/handle-command.cpp), like the terminal of ../embedded.
 * The board runs [ESPxxx] commands itself and answers with their output (text,
 * or JSON with `json`); anything else goes to the printer and the answer is
 * "ESP3D says: command forwarded". Guests are refused (HTTP 401).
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
        if (!res.ok) throw new Error(`The board answered ${res.status}`);
        return res.text();
    }
}

export let espCommands: EspCommands = new HttpEspCommands();

/** Swap the client, e.g. for a mock in tests. */
export function setEspCommands(c: EspCommands) {
    espCommands = c;
}

/** JSON answers pretty-printed (like the embedded page), others as they come. */
export function formatAnswer(text: string): string {
    const t = text.trim();
    if (t.startsWith("{") || t.startsWith("[")) {
        try {
            return JSON.stringify(JSON.parse(t), null, 2);
        } catch {
            // not JSON after all, e.g. "[List of ESP3D commands]"
        }
    }
    return text.replace(/\n+$/, "");
}

// ---------------------------------------------------------- terminal log

export type TermKind = "cmd" | "ok" | "warn";

export interface TermLine {
    text: string;
    kind: TermKind;
}

/** Lines kept, like the 300 of the embedded page. */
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
