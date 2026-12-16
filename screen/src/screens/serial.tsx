/*
 * Serial terminal: the UART through the WebSocket bridge. What is typed goes
 * to the UART with the chosen line ending ("\xNN" sends a raw byte); what the
 * UART sends shows as text or hex. The connection holds the UART, so it is
 * closed when leaving the page; the log stays.
 */
import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { backOf, link, ScreenProps } from "../core/app";
import { board } from "../core/board";
import { TermKind } from "../core/espcmd";
import { Icon } from "../core/icons";
import { encodeLine, hex, LineEnd, uart } from "../core/uart";
import { Empty, Header, Seg } from "../core/ui";

/** Lines kept per view. */
export const SERIAL_LINES = 500;

interface Line {
    text: string;
    kind: TermKind;
}

/** Both views, filled as bytes come and go; kept while the app runs. */
const log = { text: [] as Line[], hex: [] as Line[], open: false, decoder: new TextDecoder() };

function push(lines: Line[], line: Line) {
    lines.push(line);
    lines.splice(0, Math.max(0, lines.length - SERIAL_LINES));
}

/** UART text: continues the last received line until a newline. */
function received(bytes: Uint8Array) {
    push(log.hex, { text: "< " + hex(bytes), kind: "ok" });
    const text = log.decoder
        .decode(bytes, { stream: true })
        .replace(/\r(?!\n)/g, "\n")
        .replace(/\r\n/g, "\n");
    const parts = text.split("\n");
    parts.forEach((part, i) => {
        if (i === 0 && log.open) log.text[log.text.length - 1].text += part;
        else if (part || i < parts.length - 1) push(log.text, { text: part, kind: "ok" });
    });
    log.open = !text.endsWith("\n") && log.text.length > 0;
}

function sent(text: string, bytes: Uint8Array) {
    push(log.hex, { text: "> " + hex(bytes), kind: "cmd" });
    push(log.text, { text: "> " + text, kind: "cmd" });
    log.open = false;
}

function info(text: string) {
    push(log.text, { text, kind: "warn" });
    push(log.hex, { text, kind: "warn" });
    log.open = false;
}

export function resetSerial() {
    log.text = [];
    log.hex = [];
    log.open = false;
    log.decoder = new TextDecoder();
}

const ENDINGS: Array<{ value: LineEnd; label: string }> = [
    { value: "", label: "None" },
    { value: "\n", label: "LF" },
    { value: "\r", label: "CR" },
    { value: "\r\n", label: "CRLF" },
];
const END_KEY = "serial.lineEnd";
const HEX_KEY = "serial.hex";

const STATE_TEXT = {
    off: "Not connected",
    connecting: "Connecting…",
    open: "Connected",
    refused: "Refused",
    closed: "Disconnected",
} as const;

export function SerialScreen({ params }: ScreenProps) {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    const [end, setEnd] = useState<LineEnd>(() => (localStorage.getItem(END_KEY) ?? "\n") as LineEnd);
    const [hexView, setHexView] = useState(() => localStorage.getItem(HEX_KEY) === "1");
    const input = useRef<HTMLInputElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const port = board.info.webSocketPort;

    useEffect(() => {
        board.loadInfo();
        const offData = uart.onData((bytes) => {
            received(bytes);
            rerender(0);
        });
        const offState = uart.subscribe(() => {
            if (uart.state === "open") info("--- connected");
            if (uart.state === "refused") info(`--- refused: ${uart.reason}`);
            if (uart.state === "closed") info(`--- ${uart.reason}`);
        });
        return () => {
            offData();
            offState();
            uart.close();
        };
    }, []);

    // Keep the newest line in view.
    useEffect(() => {
        const el = box.current;
        if (el) el.scrollTop = el.scrollHeight;
    });

    const connected = uart.state === "open" || uart.state === "connecting";
    const send = () => {
        const el = input.current;
        if (!el || uart.state !== "open") return;
        const bytes = encodeLine(el.value, end);
        if (!bytes.length) return;
        if (uart.send(bytes)) sent(el.value, bytes);
        el.value = "";
        rerender(0);
    };

    if (board.info.version && !port) {
        return (
            <div class="screen">
                <Header title="Terminal" back={backOf(params, "main")} />
                <Empty icon="terminal" title="The WebSocket bridge is off">
                    <a href={link("ports", { back: "serial" })} class="text-btn">
                        Turn it on in Ports
                    </a>
                </Empty>
            </div>
        );
    }

    const lines = hexView ? log.hex : log.text;
    return (
        <div class="screen">
            <Header title="Terminal" back={backOf(params, "main")}>
                <button
                    class="text-btn"
                    onClick={() => {
                        resetSerial();
                        rerender(0);
                    }}
                >
                    Clear
                </button>
            </Header>

            <div class="card" style="flex-direction:row;align-items:center;gap:12px;padding:10px 14px">
                <span class={`dot ${uart.state === "open" ? "live" : ""}`} />
                <span class="col" style="flex:1;gap:1px;min-width:0">
                    <span style="font-size:15px;font-weight:600" role="status" aria-label="Connection">
                        {STATE_TEXT[uart.state]}
                    </span>
                    <span class="micro ellipsis">
                        {uart.state === "refused" || uart.state === "closed" ? uart.reason : port ? `WebSocket port ${port}` : ""}
                    </span>
                </span>
                <button
                    class={`btn btn-sm ${connected ? "btn-secondary" : "btn-green"}`}
                    disabled={!port}
                    onClick={() => (connected ? uart.close() : uart.open(port))}
                >
                    {connected ? "Disconnect" : "Connect"}
                </button>
            </div>

            <div ref={box} class="fill console-log scroll" role="log" aria-live="polite" aria-label="UART log">
                {lines.length === 0 && <span style="color:var(--muted)">Connect, then type below. What the UART sends shows here.</span>}
                {lines.map((l, i) => (
                    <span key={i} style={`color:var(--log-${l.kind})`}>
                        {l.text}
                    </span>
                ))}
            </div>

            <div style="display:flex;gap:8px;align-items:center">
                <Seg
                    items={ENDINGS}
                    value={end}
                    onPick={(v) => {
                        setEnd(v);
                        localStorage.setItem(END_KEY, v);
                    }}
                    style="flex:1;--seg-h:36px;--seg-fs:13px"
                />
                <button
                    class={`pill ${hexView ? "on" : ""}`}
                    role="switch"
                    aria-checked={hexView}
                    onClick={() => {
                        setHexView(!hexView);
                        localStorage.setItem(HEX_KEY, hexView ? "0" : "1");
                    }}
                >
                    Hex
                </button>
            </div>

            <div style="display:flex;gap:8px">
                <label style="flex:1;height:56px;border-radius:18px;background:var(--surface);border:1px solid var(--line-strong);display:flex;align-items:center;gap:8px;padding:0 14px">
                    <span class="mono" style="color:var(--orange)">
                        &gt;
                    </span>
                    <input
                        ref={input}
                        aria-label="Send to the UART"
                        disabled={uart.state !== "open"}
                        onKeyDown={(e) => e.key === "Enter" && send()}
                        placeholder={uart.state === "open" ? "Text, \\x1b for a raw byte" : "Connect first"}
                        autocomplete="off"
                        autocapitalize="off"
                        spellcheck={false}
                        style="flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--text);font-family:var(--font-mono);font-size:15px"
                    />
                </label>
                <button aria-label="Send" class="btn btn-orange" style="width:56px" disabled={uart.state !== "open"} onClick={send}>
                    <Icon name="send" />
                </button>
            </div>
        </div>
    );
}
