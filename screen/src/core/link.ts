/*
 * Link to the printer: the ESP3D data WebSocket in plain text.
 *
 * ws://<board>:<port>/ with no subprotocol (docs/specs/websockets_protocol_V1.md,
 * "Data WebSocket", text mode). G-code goes out as text lines; everything the
 * printer prints comes back as text frames, split here into lines. ESP3D's own
 * commands ([ESPxxx]) stay on HTTP (/command), except the socket's login.
 *
 *  - Off until the user connects (Home's printer switch): the page starts in
 *    offline mode, talking to the ESP3D board only.
 *  - Port: [ESP161] over HTTP, 8282 by default.
 *  - On connect the board sends one welcome line. "..., please enter a command
 *    with credentials." means authentication is on: the socket is a guest until
 *    it sends [ESP500] pwd=<password> (answer "admin" / "user"). The password is
 *    the one typed on the login screen, kept for the browser tab.
 *  - One client at a time: another one gets "error: another client is already
 *    connected" and is closed.
 *  - The board forwards lines at once, with no flow control, and Marlin's input
 *    buffer is small. So one command at a time: the next one leaves on Marlin's
 *    "ok", or after OK_TIMEOUT if none comes (another client's "ok" cannot be
 *    told apart, so this is pacing, not a strict command/answer match).
 *    "busy: processing" (Marlin's keepalive during long commands) restarts
 *    that wait. A command can be sent quiet: the lines up to its ok come with
 *    quiet = true, so the screen can keep its own queries out of the console.
 */
import { espCommands } from "./espcmd";

/** off: not wanted (offline mode); offline: wanted, but the socket is down and retrying. */
export type LinkState = "off" | "offline" | "connecting" | "login" | "busy" | "online";

export const DEFAULT_PORT = 8282;
/** Longest wait for an "ok" before the next command leaves (long moves send "busy:"). */
export const OK_TIMEOUT = 3000;
/** Pause before reconnecting; longer while another client holds the socket. */
export const RETRY_MS = 3000;
export const BUSY_RETRY_MS = 10000;
/** Commands waiting beyond this are dropped: taps must not run minutes later. */
export const QUEUE_MAX = 32;

const PASSWORD_KEY = "esp3d-stream-pwd";

export class PrinterLink {
    state: LinkState = "off";
    /** The board asked for credentials (authentication is on). */
    authRequired = false;
    port = DEFAULT_PORT;

    private ws: WebSocket | null = null;
    private rx = "";
    private welcomed = false;
    private authenticating = false;
    private queue: Array<{ cmd: string; quiet: boolean }> = [];
    /** The command waiting for its ok; null when none. */
    private inFlight: { cmd: string; quiet: boolean } | null = null;
    private okTimer = 0;
    private retryTimer = 0;
    private running = false;
    private lineListeners = new Set<(line: string, quiet: boolean) => void>();
    private stateListeners = new Set<() => void>();

    /**
     * Every line the printer (or the board) sends on the socket; quiet when it
     * answers a quiet command (it came before that command's ok).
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
        try {
            const port = parseInt(await espCommands.send("[ESP161]"), 10);
            if (port > 0 && port < 65536) this.port = port;
        } catch {
            // guest or no answer: keep the default port
        }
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

    /** Remembers the password of the login screen and logs the socket in with it. */
    login(password: string) {
        try {
            sessionStorage.setItem(PASSWORD_KEY, password);
        } catch {
            // storage refused (private mode): the password lives until reload
            this.memoryPassword = password;
        }
        if (this.ws && this.welcomed && this.state === "login") this.authenticate();
    }

    /** Forgets the password and logs the socket out. */
    logout() {
        this.forgetPassword();
        if (this.ws && this.state === "online" && this.authRequired) {
            this.raw("[ESP500]LOGOUT");
            this.dropQueue();
            this.setState("login");
        }
    }

    // ------------------------------------------------------------ socket

    private memoryPassword: string | null = null;

    private password(): string | null {
        try {
            return sessionStorage.getItem(PASSWORD_KEY) ?? this.memoryPassword;
        } catch {
            return this.memoryPassword;
        }
    }

    private forgetPassword() {
        this.memoryPassword = null;
        try {
            sessionStorage.removeItem(PASSWORD_KEY);
        } catch {
            // nothing stored
        }
    }

    private connect() {
        this.close();
        this.setState("connecting");
        this.rx = "";
        this.welcomed = false;
        this.authenticating = false;
        const ws = new WebSocket(`ws://${location.hostname}:${this.port}/`);
        this.ws = ws;
        ws.onmessage = (e) => {
            if (this.ws !== ws || typeof e.data !== "string") return; // binary frames: file transfer, not ours
            this.receive(e.data);
        };
        ws.onclose = () => {
            if (this.ws !== ws) return;
            this.ws = null;
            this.dropQueue();
            if (this.state !== "busy") this.setState("offline");
            this.retry(this.state === "busy" ? BUSY_RETRY_MS : RETRY_MS);
        };
    }

    private close() {
        const ws = this.ws;
        this.ws = null;
        this.dropQueue();
        if (ws) {
            ws.onmessage = ws.onclose = null;
            ws.close();
        }
    }

    private retry(ms: number) {
        clearTimeout(this.retryTimer);
        if (this.running) this.retryTimer = window.setTimeout(() => this.connect(), ms);
    }

    private raw(line: string) {
        this.ws?.send(line + "\n");
    }

    private receive(text: string) {
        this.rx += text;
        const lines = this.rx.split("\n");
        this.rx = lines.pop() ?? ""; // an unfinished line waits for the next frame
        for (const l of lines) {
            const line = l.replace(/\r$/, "");
            if (line.trim()) this.handle(line);
        }
    }

    private handle(line: string) {
        if (line.startsWith("error: another client is already connected")) {
            this.setState("busy");
            return;
        }
        if (!this.welcomed) {
            if (!line.startsWith("Welcome")) return; // whatever came before the welcome is not ours
            this.welcomed = true;
            this.authRequired = /credentials/.test(line);
            if (!this.authRequired) this.setState("online");
            else if (this.password()) this.authenticate();
            else this.setState("login");
            return;
        }
        if (this.authenticating) {
            if (line === "admin" || line === "user") {
                this.authenticating = false;
                this.setState("online");
                return;
            }
            if (/^Wrong password|^guest$|^Not authenticated$/.test(line)) {
                this.authenticating = false;
                this.forgetPassword();
                this.setState("login");
                return;
            }
        }
        if (line === "session expired" || line.startsWith("error: authentication required")) {
            this.dropQueue();
            if (this.password() && !this.authenticating) this.authenticate();
            else this.setState("login");
            return;
        }
        const quiet = this.inFlight?.quiet === true;
        this.lineListeners.forEach((fn) => fn(line, quiet));
        if (/^ok\b/.test(line)) this.acknowledge();
        else if (this.inFlight && /busy:/.test(line)) this.armOkTimer(); // still working on it
    }

    private authenticate() {
        const pwd = this.password();
        if (!pwd) return this.setState("login");
        this.authenticating = true;
        this.setState("connecting");
        this.raw(`[ESP500] pwd=${pwd}`);
    }

    // ------------------------------------------------------------- queue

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
        this.forgetPassword();
        this.authRequired = false;
        this.port = DEFAULT_PORT;
        this.lineListeners.clear();
        this.stateListeners.clear();
    }
}

export const link = new PrinterLink();
