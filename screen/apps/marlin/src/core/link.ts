/*
 * Link to the printer: Marlin's G-code over the board's UART bridge.
 *
 * The bytes go through generic's UART link (core/uart.ts): the bridge's
 * WebSocket, ws://<board>:<port>/, bytes as they are both ways, UART bytes
 * back as binary frames. Here they become text lines.
 *
 *  - Off until the user connects (Home's printer switch): the page starts in
 *    offline mode, talking to the ESP3D board only.
 *  - Port: [ESP800] WebSocketPort (board.info), 8282 when the board does not say.
 *  - The board gives the UART to one client at a time, telnet or WebSocket.
 *    Another one gets its refusal ("error: ...") and is closed: busy, retried
 *    after BUSY_RETRY_MS. A dropped socket is retried after RETRY_MS.
 *  - The board forwards bytes at once, with no flow control, and Marlin's input
 *    buffer is small. So one command at a time: the next one leaves on Marlin's
 *    "ok", or after OK_TIMEOUT if none comes (another client's "ok" cannot be
 *    told apart, so this is pacing, not a strict command/answer match).
 *    "busy: processing" (Marlin's keepalive during long commands) restarts
 *    that wait. A command can be sent quiet: the lines up to its ok come with
 *    quiet = true, so the screen can keep its own queries out of the console.
 */
import { board } from "@generic/core/board";
import { uart } from "@generic/core/uart";

/** off: not wanted (offline mode); offline: wanted, but the socket is down and retrying. */
export type LinkState = "off" | "offline" | "connecting" | "busy" | "online";

export const DEFAULT_PORT = 8282;
/** Longest wait for an "ok" before the next command leaves (long moves send "busy:"). */
export const OK_TIMEOUT = 3000;
/** Pause before reconnecting; longer while another client holds the UART. */
export const RETRY_MS = 3000;
export const BUSY_RETRY_MS = 10000;
/** Commands waiting beyond this are dropped: taps must not run minutes later. */
export const QUEUE_MAX = 32;

export class PrinterLink {
    state: LinkState = "off";
    port = DEFAULT_PORT;
    /** Why the board refused or closed the UART, as the UART link says it. */
    reason = "";

    private rx = "";
    private decoder = new TextDecoder();
    private encoder = new TextEncoder();
    private queue: Array<{ cmd: string; quiet: boolean }> = [];
    /** The command waiting for its ok; null when none. */
    private inFlight: { cmd: string; quiet: boolean } | null = null;
    private okTimer = 0;
    private retryTimer = 0;
    private running = false;
    private detach: (() => void) | null = null;
    private lineListeners = new Set<(line: string, quiet: boolean) => void>();
    private stateListeners = new Set<() => void>();

    /**
     * Every line the printer sends; quiet when it answers a quiet command
     * (it came before that command's ok).
     */
    onLine(fn: (line: string, quiet: boolean) => void): () => void {
        this.lineListeners.add(fn);
        return () => void this.lineListeners.delete(fn);
    }

    onState(fn: () => void): () => void {
        this.stateListeners.add(fn);
        return () => void this.stateListeners.delete(fn);
    }

    /** The user wants the printer connected (between start() and stop()). */
    get active(): boolean {
        return this.running;
    }

    /** Connects, and keeps reconnecting until stop(). */
    async start() {
        if (this.running) return;
        this.running = true;
        this.setState("connecting");
        if (!board.info.webSocketPort) await board.loadInfo(); // a guest gets no answer: the default port
        const port = board.info.webSocketPort;
        if (port > 0 && port < 65536) this.port = port;
        if (this.running) this.connect();
    }

    stop() {
        this.running = false;
        clearTimeout(this.retryTimer);
        this.close();
        this.setState("off");
    }

    /**
     * Queues a G-code line. Returns false, and sends nothing, when the printer
     * is not connected or too many commands are already waiting.
     */
    send(line: string, quiet = false): boolean {
        const cmd = line.trim();
        if (!cmd || this.state !== "online" || this.queue.length >= QUEUE_MAX) return false;
        this.queue.push({ cmd, quiet });
        this.pump();
        return true;
    }

    // ------------------------------------------------------------ socket

    private connect() {
        this.close();
        this.rx = "";
        this.decoder = new TextDecoder();
        const offState = uart.subscribe(() => this.uartChanged());
        const offData = uart.onData((bytes) => this.receive(this.decoder.decode(bytes, { stream: true })));
        this.detach = () => {
            offState();
            offData();
        };
        uart.open(this.port);
    }

    private uartChanged() {
        switch (uart.state) {
            case "connecting":
                return this.setState("connecting");
            case "open":
                this.reason = "";
                return this.setState("online");
            case "refused":
                this.reason = uart.reason;
                this.close();
                this.setState("busy");
                return this.retry(BUSY_RETRY_MS);
            case "closed":
                this.reason = uart.reason;
                this.close();
                this.setState("offline");
                return this.retry(RETRY_MS);
        }
    }

    /** Lets go of the UART link: no more events from it, then closes it. */
    private close() {
        this.dropQueue();
        if (!this.detach) return;
        this.detach();
        this.detach = null;
        uart.close();
    }

    private retry(ms: number) {
        clearTimeout(this.retryTimer);
        if (this.running) this.retryTimer = window.setTimeout(() => this.connect(), ms);
    }

    private raw(line: string) {
        uart.send(this.encoder.encode(line + "\n"));
    }

    private receive(text: string) {
        this.rx += text;
        const lines = this.rx.split("\n");
        this.rx = lines.pop() ?? ""; // an unfinished line waits for the next bytes
        for (const l of lines) {
            const line = l.replace(/\r$/, "");
            if (line.trim()) this.handle(line);
        }
    }

    private handle(line: string) {
        const quiet = this.inFlight?.quiet === true;
        this.lineListeners.forEach((fn) => fn(line, quiet));
        if (/^ok\b/.test(line)) this.acknowledge();
        else if (this.inFlight && /busy:/.test(line)) this.armOkTimer(); // still working on it
    }

    // ------------------------------------------------------------- queue

    /** The command the printer is answering (sent, its ok not yet back); null when none. */
    get current(): string | null {
        return this.inFlight?.cmd ?? null;
    }

    /** Nothing waiting and nothing on its way: a good moment for a poll. */
    get idle(): boolean {
        return this.state === "online" && !this.inFlight && !this.queue.length;
    }

    private pump() {
        if (this.inFlight || !this.queue.length || this.state !== "online") return;
        this.inFlight = this.queue.shift()!;
        this.raw(this.inFlight.cmd);
        this.armOkTimer();
    }

    private armOkTimer() {
        clearTimeout(this.okTimer);
        this.okTimer = window.setTimeout(() => this.acknowledge(), OK_TIMEOUT);
    }

    private acknowledge() {
        clearTimeout(this.okTimer);
        this.inFlight = null;
        this.pump();
    }

    private dropQueue() {
        clearTimeout(this.okTimer);
        this.queue = [];
        this.inFlight = null;
    }

    private setState(s: LinkState) {
        if (s === this.state) return;
        this.state = s;
        if (s !== "online") this.dropQueue();
        this.stateListeners.forEach((fn) => fn());
    }

    /** Back to a fresh, stopped link (tests). */
    reset() {
        this.stop();
        this.reason = "";
        this.port = DEFAULT_PORT;
        this.lineListeners.clear();
        this.stateListeners.clear();
    }
}

export const link = new PrinterLink();
