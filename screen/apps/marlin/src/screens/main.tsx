import { useEffect } from "preact/hooks";
import { link, toast } from "@generic/core/app";
import { board } from "@generic/core/board";
import { duration } from "@generic/core/html";
import { Icon, IconName } from "../core/icons";
import { link as printerLink } from "../core/link";
import { Heater, Job, printer } from "../core/printer";
import { LinkStatus, ProgressBar, startPrinter, Toggle } from "../core/ui";

/** [route, label, sub, icon, accent, needs the printer] */
const TILES: Array<[route: string, label: string, sub: string, icon: IconName, accent: string, online: boolean]> = [
    ["preheat", "Preheat", "Nozzle & bed", "thermometer", "green", true],
    ["motion", "Motion", "Jog & home axes", "move", "orange", true],
    ["filament", "Filament", "Load / unload", "spool", "blue", true],
    ["tools", "Tools", "Level, endstops, G-code", "wrench", "blue", true],
    ["esp", "ESP3D", "Wi-Fi, UART, update", "wifi", "green", false],
    ["eeprom", "Printer settings", "EEPROM values", "sliders", "orange", true],
];

/** Faded look of what needs the printer while it is not connected. */
const DIM = "opacity:.4";

function TempCell({ label, h, color }: { label: string; h: Heater; color: string }) {
    const known = printer.tempsKnown;
    return (
        <div class="col" style="gap:4px">
            <span class="cap">{label}</span>
            <span class="mono" style={`font-size:28px;color:${known ? color : "var(--muted)"}`}>
                {known ? Math.round(h.current) : "--"}°
            </span>
            <span class="cap">{!known ? "reading…" : h.target > 0 ? `→ ${h.target}°` : "target off"}</span>
        </div>
    );
}

function PrintCard() {
    const job = printer.job;
    if (!job) {
        return (
            <a
                href={link("files")}
                style="display:flex;align-items:center;justify-content:space-between;height:80px;padding:0 20px;border-radius:22px;background:var(--red);color:var(--on-red)"
            >
                <div class="col" style="gap:4px">
                    <span style="font-size:24px;font-weight:700;letter-spacing:-0.02em">Print</span>
                    <span style="font-size:14px;font-weight:500">Choose a file on the SD card</span>
                </div>
                <span style="width:52px;height:52px;border-radius:16px;background:var(--on-red);color:var(--red);display:grid;place-items:center">
                    <Icon name="printer" size={26} />
                </span>
            </a>
        );
    }
    const paused = job.status === "paused";
    const color = paused ? "var(--orange)" : "var(--green)";
    return (
        <a
            href={link("printing")}
            style={`display:flex;flex-direction:column;justify-content:center;gap:10px;height:80px;padding:0 16px;border-radius:22px;background:var(--surface);border:1px solid ${paused ? "rgba(245,165,36,.4)" : "rgba(52,199,123,.35)"}`}
        >
            <div style="display:flex;align-items:center;gap:10px">
                <Icon name={paused ? "pause" : "printer"} size={20} style={`color:${color}`} />
                <span class="ellipsis" style="flex:1;font-size:15px;font-weight:600">
                    {job.file.name}
                </span>
                <span class="cap">{paused ? "Paused" : remaining(job)}</span>
                <span class="mono" style={`font-size:18px;color:${color}`}>
                    {Math.floor(job.progress * 100)}%
                </span>
            </div>
            <ProgressBar pct={job.progress * 100} color={color} />
        </a>
    );
}

/** "~25m left", or the time so far until there is enough progress to tell. */
function remaining(job: Job): string {
    const left = printer.remaining(job);
    return left === null ? `${duration(job.elapsed)} in` : `~${duration(left)} left`;
}

const LINK_TITLE = { off: "Offline mode", connecting: "Connecting…", offline: "Printer offline", busy: "Printer in use" } as const;

function title(): string {
    const s = printerLink.state;
    if (s !== "online") return LINK_TITLE[s];
    const job = printer.job;
    if (job) return `${job.status === "paused" ? "Paused" : "Printing"} ${Math.floor(job.progress * 100)}%`;
    return printer.isHeating() ? "Heating" : "Ready to print";
}

export function MainScreen() {
    useEffect(() => void board.loadInfo(), []);
    const h = printer.heaters;
    const online = printerLink.state === "online";
    return (
        <div class="screen">
            <div class="hdr" style="justify-content:space-between">
                <div class="col" style="gap:2px">
                    <span style="font-size:13px;color:var(--muted);font-weight:500">
                        {board.info.hostname || location.hostname} · {printer.machine.firmware}
                    </span>
                    <h1 style="font-size:24px;font-weight:700;letter-spacing:-0.02em">{title()}</h1>
                </div>
                <div style="display:flex;align-items:center;gap:10px">
                    <Toggle
                        size="sm"
                        label="Printer connection"
                        on={printerLink.active}
                        onClick={() => (printerLink.active ? printerLink.stop() : startPrinter())}
                    />
                    <a
                        href={link("wifi", { back: "main" })}
                        class="icon-btn"
                        aria-label="Wi-Fi"
                        style={`color:${board.info.wifiMode === "STA" ? "var(--green)" : "var(--muted)"}`}
                    >
                        <Icon name="wifi" />
                    </a>
                </div>
            </div>

            {online ? (
                <a
                    href={link("preheat")}
                    class="card temps3"
                    style={`padding:16px;gap:8px;grid-template-columns:repeat(${printer.extruders + 1},minmax(0,1fr))`}
                >
                    <TempCell label={printer.extruders === 2 ? "Nozzle 1" : "Nozzle"} h={h.e0} color="var(--orange)" />
                    {printer.extruders === 2 && <TempCell label="Nozzle 2" h={h.e1} color="var(--orange)" />}
                    <TempCell label="Bed" h={h.bed} color="var(--blue)" />
                </a>
            ) : (
                <LinkStatus />
            )}

            <div style={online ? "" : DIM}>
                <PrintCard />
            </div>

            <div class="fill" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:12px">
                {TILES.map(([route, label, sub, icon, accent, needs]) => (
                    <a key={route} href={link(route, { back: "main" })} class={`tile bg-${accent}-tint`} style={needs && !online ? DIM : undefined}>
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

            <div class="grid-3">
                <button class="quick-btn" disabled={!online} onClick={() => printer.home()}>
                    <Icon name="home" size={18} />
                    Home all
                </button>
                <button
                    class="quick-btn"
                    disabled={!online}
                    onClick={() => {
                        printer.coolDown();
                        toast("Heaters off");
                    }}
                >
                    <Icon name="snowflake" size={18} />
                    Cool down
                </button>
                <button
                    class="quick-btn"
                    disabled={!online}
                    onClick={() => {
                        printer.send("M84");
                        toast("Motors off");
                    }}
                >
                    <Icon name="power" size={18} />
                    Motors off
                </button>
            </div>
        </div>
    );
}
