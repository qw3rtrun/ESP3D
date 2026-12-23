import { useEffect } from "preact/hooks";
import { backOf, link, ScreenProps } from "@generic/core/app";
import { Icon } from "../core/icons";
import { Axis, printer, SwitchState } from "../core/printer";
import { Header } from "../core/ui";

const AXES: Array<[Axis, string]> = [
    ["x", "green"],
    ["y", "orange"],
    ["z", "blue"],
];

/** A switch box: Triggered (orange), Open, "Not fitted" (absent from M119), "…" (no report yet). */
function State({ on, known, style }: { on: SwitchState; known: boolean; style?: string }) {
    if (!known || on === null) {
        return (
            <span class="es es-none" style={style}>
                {known ? "Not fitted" : "…"}
            </span>
        );
    }
    return (
        <span class={on ? "es es-on" : "es"} style={style}>
            <span class="dot" style={`background:var(--${on ? "on-orange" : "disabled"})`} />
            {on ? "Triggered" : "Open"}
        </span>
    );
}

export function EndstopsScreen({ params }: ScreenProps) {
    // Poll the switches (M119) at once, then every second while the screen is open.
    useEffect(() => {
        printer.pollEndstops();
        const t = setInterval(() => printer.pollEndstops(), 1000);
        return () => clearInterval(t);
    }, []);

    const sw = printer.switches;
    const known = sw !== null;
    return (
        <div class="screen">
            <Header title="Endstops" back={backOf(params, "tools")}>
                {known && (
                    <span class="pill" style="background:var(--green-tint);color:var(--green);font-weight:600;gap:6px">
                        <span class="dot live" style="background:var(--green)" />
                        Live · 1 s
                    </span>
                )}
            </Header>

            <div class="fill" style="display:flex;flex-direction:column;justify-content:space-between;gap:10px">
                <div class="card">
                    <div class="cap" style="display:flex;gap:8px;padding-left:52px">
                        <span style="flex:1;text-align:center">MIN</span>
                        <span style="flex:1;text-align:center">MAX</span>
                    </div>
                    {AXES.map(([a, color]) => (
                        <div key={a} style="display:flex;align-items:center;gap:8px">
                            <span style={`width:44px;font-size:20px;font-weight:700;color:var(--${color})`}>{a.toUpperCase()}</span>
                            <State on={sw ? sw.axes[a][0] : null} known={known} />
                            <State on={sw ? sw.axes[a][1] : null} known={known} />
                        </div>
                    ))}
                </div>

                <div class="card">
                    <span class="card-title">Filament runout sensors</span>
                    {known && sw!.runout.length === 0 && <span style="font-size:14px;color:var(--muted)">None reported by the printer</span>}
                    {(known ? sw!.runout : [null]).map((t, i) => (
                        <div key={i} style="display:flex;align-items:center;gap:8px">
                            <span style="flex:1;font-size:14px;color:var(--text-2)">Sensor {i + 1}</span>
                            <State on={t} known={known} style="flex:none;width:140px" />
                        </div>
                    ))}
                </div>

                <div class="tip">
                    <span class="chip-icon" style="background:var(--blue-tint-2);color:var(--blue)">
                        <Icon name="info" size={18} />
                    </span>
                    <span>
                        Press each switch by hand. Its box should turn orange; if a different one lights up, the wiring or the MIN/MAX setting is swapped.
                    </span>
                </div>
            </div>

            <a href={link("eeprom", { back: "endstops" })} class="btn btn-sm btn-secondary">
                <Icon name="sliders" size={18} />
                Printer settings
            </a>
        </div>
    );
}
