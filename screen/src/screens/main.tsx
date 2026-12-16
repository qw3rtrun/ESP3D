/*
 * Home: who the board is, the UART and who has it, the network, and a tile
 * per page. The status ([ESP420]) refreshes every few seconds while shown.
 */
import { useEffect } from "preact/hooks";
import { link, loginLink } from "../core/app";
import { board, StatusItem } from "../core/board";
import { Icon, IconName } from "../core/icons";
import { Empty, Stat } from "../core/ui";

export const STATUS_SECONDS = 3;

/** [route, label, sub, icon, accent] */
const TILES: Array<[string, string, string, IconName, string]> = [
    ["serial", "Terminal", "Talk to the UART", "terminal", "orange"],
    ["uart", "UART", "Speed, framing, pins", "sliders", "orange"],
    ["wifi", "Wi-Fi", "Network to join, AP", "wifi", "green"],
    ["ports", "Ports", "Telnet, WebSocket, HTTP", "shuffle", "green"],
    ["security", "Security", "Passwords, login", "lock", "blue"],
    ["espupdate", "Update", "Firmware", "download", "blue"],
    ["espterm", "Commands", "[ESPxxx]", "note", "blue"],
    ["status", "Status", "Everything the board says", "info", "blue"],
];

/** First status value with this id (STA comes before AP in [ESP420]). */
export function statusValue(items: StatusItem[] | null, id: string): string {
    return items?.find((i) => i.id === id)?.value ?? "";
}

const CLIENT_TEXT: Record<string, string> = {
    none: "Free: the first telnet or WebSocket client takes it",
    telnet: "In use by a telnet client",
    websocket: "In use by a WebSocket client",
};

function UartCard() {
    const st = board.status;
    const uartText = statusValue(st, "UART");
    const client = statusValue(st, "UART client") || board.info.uartClient;
    const ip = statusValue(st, client === "telnet" ? "Telnet Client" : "Websocket Client");
    const [baud, rest = ""] = uartText.split(/ (.*)/s);
    return (
        <a href={link("uart")} class="card" style="gap:12px">
            <div style="display:flex;align-items:center;gap:12px">
                <span class="fill-orange" style="width:44px;height:44px;border-radius:13px;display:grid;place-items:center">
                    <Icon name="terminal" size={22} />
                </span>
                <span class="col" style="flex:1;gap:2px;min-width:0">
                    <span class="mono" style="font-size:20px">
                        {uartText === "OFF" ? "UART off" : baud ? `${baud} baud` : "UART"}
                    </span>
                    <span class="cap ellipsis">{rest}</span>
                </span>
                <Icon name="chevronRight" size={18} style="color:var(--muted)" />
            </div>
            <span class="cap" role="status" aria-label="UART client">
                {CLIENT_TEXT[client] ?? client}
                {ip ? ` (${ip})` : ""}
            </span>
            {st && <span class="micro">{statusValue(st, "UART bytes")}</span>}
        </a>
    );
}

function NetworkCard() {
    const st = board.status;
    const mode = statusValue(st, "wifi mode");
    const ssid = statusValue(st, "SSID");
    return (
        <a href={link("wifi")} class="card" style="gap:10px">
            <div class="grid-2">
                <Stat k={mode === "ap" ? "Access point" : "Wi-Fi"} v={ssid || "—"} />
                <Stat k="IP address" v={statusValue(st, "ip") || location.hostname} />
            </div>
            <div class="grid-2">
                <Stat k="Telnet" v={statusValue(st, "Telnet port") || "off"} />
                <Stat k="WebSocket" v={statusValue(st, "Websocket port") || "off"} />
            </div>
        </a>
    );
}

export function MainScreen() {
    useEffect(() => {
        board.loadInfo();
        board.loadStatus();
        const timer = setInterval(() => board.loadStatus(), STATUS_SECONDS * 1000);
        return () => clearInterval(timer);
    }, []);
    const i = board.info;
    const login = board.error === "login";
    return (
        <div class="screen">
            <div class="hdr" style="justify-content:space-between">
                <div class="col" style="gap:2px;min-width:0">
                    <span class="cap">{i.version ? `ESP3D bridge v${i.version}` : "ESP3D bridge"}</span>
                    <h1 class="ellipsis" style="font-size:24px;font-weight:700;letter-spacing:-0.02em">
                        {i.hostname || location.hostname}
                    </h1>
                </div>
                <a href={link("login", { back: "main" })} class="icon-btn" aria-label="Account">
                    <Icon name="lock" />
                </a>
            </div>

            {login ? (
                <Empty icon="lock" title="Log in to use the board">
                    <a href={loginLink("admin")} class="text-btn">
                        Log in
                    </a>
                </Empty>
            ) : (
                <div class="fill scroll-y" style="display:flex;flex-direction:column;gap:12px">
                    {i.setup && (
                        <div class="tip" role="note">
                            <strong>First start.</strong> Set the Wi-Fi network to join and the passwords, then restart.{" "}
                            <button type="button" class="text-btn" onClick={() => board.finishSetup()}>
                                Done
                            </button>
                        </div>
                    )}
                    <UartCard />
                    <NetworkCard />
                    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
                        {TILES.map(([route, label, sub, icon, accent]) => (
                            <a key={route} href={link(route, { back: "main" })} class={`tile bg-${accent}-tint`}>
                                <span class={`chip-icon fill-${accent}`} style="width:36px;height:36px;border-radius:11px">
                                    <Icon name={icon} />
                                </span>
                                <span class="tile-text">
                                    <span class="tile-label">{label}</span>
                                    <span class="cap opt">{sub}</span>
                                </span>
                            </a>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
