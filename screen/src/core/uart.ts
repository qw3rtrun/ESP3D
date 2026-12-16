/*
 * The serial terminal's connection: the bridge's WebSocket
 * (modules/websocket/websocket_server.cpp), ws://<host>:<port>/.
 *
 * Bytes go both ways as they are: what the page sends goes to the UART, and
 * UART bytes come back as binary frames. The board takes one client for the
 * UART across telnet and WebSocket; a refused client gets one text frame
 * ("error: ...") and is closed.
 */

export type UartState = "off" | "connecting" | "open" | "refused" | "closed";

/** Minimal WebSocket the link needs; the browser's, or a fake in tests. */
interface Socket {
    binaryType: string;
    onopen: ((e: unknown) => void) | null;
    onmessage: ((e: { data: unknown }) => void) | null;
    onclose: ((e: unknown) => void) | null;
    send(data: string | ArrayBufferView | ArrayBuffer): void;
    close(): void;
}

export class UartLink {
    state: UartState = "off";
    /** why it was refused or closed */
    reason = "";
    bytesIn = 0;
    bytesOut = 0;
    private ws: Socket | null = null;
    private listeners = new Set<() => void>();
    private dataListeners = new Set<(bytes: Uint8Array) => void>();

    subscribe(fn: () => void): () => void {
        this.listeners.add(fn);
        return () => void this.listeners.delete(fn);
    }

    /** UART bytes as they arrive. */
    onData(fn: (bytes: Uint8Array) => void): () => void {
        this.dataListeners.add(fn);
        return () => void this.dataListeners.delete(fn);
    }

    private set(state: UartState, reason = "") {
        this.state = state;
        this.reason = reason;
        this.listeners.forEach((fn) => fn());
    }

    /** port: the board's WebSocket port ([ESP800] WebSocketPort). */
    open(port: number, host = location.hostname) {
        this.close();
        const ws = new WebSocket(`ws://${host}:${port}/`) as unknown as Socket;
        ws.binaryType = "arraybuffer";
        this.ws = ws;
        this.set("connecting");
        ws.onopen = () => this.ws === ws && this.set("open");
        ws.onmessage = (e) => {
            if (this.ws !== ws) return;
            if (typeof e.data === "string") {
                // only the board's own refusal comes as text
                this.set("refused", e.data.replace(/^error:\s*/, ""));
                return;
            }
            const bytes = new Uint8Array(e.data as ArrayBuffer);
            this.bytesIn += bytes.length;
            this.dataListeners.forEach((fn) => fn(bytes));
        };
        ws.onclose = () => {
            if (this.ws !== ws) return;
            this.ws = null;
            if (this.state !== "refused") this.set("closed", this.state === "connecting" ? "No answer from the board" : "The board closed the connection");
        };
    }

    close() {
        const ws = this.ws;
        this.ws = null;
        ws?.close();
        if (this.state !== "off") this.set("off");
    }

    /** Sends bytes to the UART; false if not connected. */
    send(data: Uint8Array): boolean {
        if (this.state !== "open" || !this.ws) return false;
        this.ws.send(data);
        this.bytesOut += data.length;
        return true;
    }

    reset() {
        this.close();
        this.bytesIn = this.bytesOut = 0;
        this.reason = "";
        this.listeners.clear();
        this.dataListeners.clear();
    }
}

export const uart = new UartLink();

// ------------------------------------------------------------- encoding

export type LineEnd = "" | "\n" | "\r" | "\r\n";

/** Text as UTF-8 bytes, with the line ending; "\xNN" escapes send raw bytes. */
export function encodeLine(text: string, end: LineEnd): Uint8Array {
    const out: number[] = [];
    const enc = new TextEncoder();
    const parts = (text + end).split(/(\\x[0-9a-fA-F]{2})/);
    for (const p of parts) {
        if (/^\\x[0-9a-fA-F]{2}$/.test(p)) out.push(parseInt(p.slice(2), 16));
        else out.push(...enc.encode(p));
    }
    return new Uint8Array(out);
}

/** "0d 0a 41" */
export function hex(bytes: Uint8Array): string {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}
