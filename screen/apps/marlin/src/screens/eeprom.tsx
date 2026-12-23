/*
 * Printer settings: the EEPROM settings of the printer's firmware.
 *
 * Read with M503 (quietly) when the page opens: every setting the screen
 * knows (EEPROM_CODES) under Marlin's own titles, so it shows what this
 * firmware has. A value opens the keypad; the new one is sent at once (in
 * RAM) and the list is read again. Save writes them to EEPROM (M500), Revert
 * reads them back from it (M501).
 */
import { useEffect } from "preact/hooks";
import { backOf, link, ScreenProps, toast } from "@generic/core/app";
import { Icon } from "../core/icons";
import { EEPROM_SWITCHES, EepromSetting, printer } from "../core/printer";
import { Header, Toggle } from "../core/ui";

/** Names for parameters that are not an axis. */
const NAMES: Record<string, Record<string, string>> = {
    M145: { H: "Nozzle", B: "Bed", F: "Fan" },
    M204: { P: "Print", R: "Retract", T: "Travel" },
    M205: { B: "Min segment µs", S: "Min feedrate", T: "Min travel feedrate", J: "Junction deviation", X: "Jerk X", Y: "Jerk Y", Z: "Jerk Z", E: "Jerk E" },
    M207: { S: "Length", W: "Swap length", F: "Feedrate", Z: "Z lift" },
    M208: { S: "Extra length", W: "Extra swap length", F: "Feedrate", R: "Swap feedrate" },
    M900: { K: "K factor" },
};

/** The settings in their groups (Marlin's titles), each value with its place in the list. */
function groups(list: EepromSetting[]): Array<[string, Array<[EepromSetting, number]>]> {
    const out: Array<[string, Array<[EepromSetting, number]>]> = [];
    list.forEach((s, n) => {
        const last = out[out.length - 1];
        if (last && last[0] === s.title) last[1].push([s, n]);
        else out.push([s.title, [[s, n]]]);
    });
    return out;
}

function Rows({ s, n }: { s: EepromSetting; n: number }) {
    if (EEPROM_SWITCHES.has(s.code)) {
        const on = s.params[0]?.[1] !== "0";
        const label = s.title || s.code;
        return (
            <div class="list-row">
                <span style="flex:1">{label}</span>
                <Toggle on={on} label={label} size="sm" onClick={() => printer.setEeprom(s, "S", on ? 0 : 1)} />
            </div>
        );
    }
    return (
        <>
            {s.params.map(([letter, value]) => (
                <a key={letter} href={link("keypad", { h: `eeprom:${n}:${letter}`, back: "eeprom" })} class="list-row">
                    <span style="flex:1">
                        {s.index && <span class="opt">{s.index} · </span>}
                        {NAMES[s.code]?.[letter] ?? letter}
                    </span>
                    <span class="val mono" style="font-weight:500">
                        {value}
                        <Icon name="chevronRight" size={16} />
                    </span>
                </a>
            ))}
        </>
    );
}

export function EepromScreen({ params }: ScreenProps) {
    useEffect(() => printer.readEeprom(), []);
    const list = printer.eeprom;
    const b = printer.machine.buildSize;

    return (
        <div class="screen">
            <Header title="Printer settings" back={backOf(params, "tools")} />

            <div class="fill" style="display:flex;flex-direction:column;gap:10px;overflow-y:auto">
                {!list && (
                    <div class="card" style="align-items:center;color:var(--muted);font-size:14px">
                        Reading the settings from the printer…
                    </div>
                )}
                {list && !list.length && (
                    <div class="card" style="align-items:center;color:var(--muted);font-size:14px">
                        The printer reported no settings
                    </div>
                )}
                {list &&
                    groups(list).map(([title, items]) => (
                        <div key={title} class="col" style="gap:6px">
                            <span class="group-title">
                                {title || items[0][0].code} <span class="opt">{items[0][0].code}</span>
                            </span>
                            <div class="list">
                                {items.map(([s, n]) => (
                                    <Rows key={n} s={s} n={n} />
                                ))}
                            </div>
                        </div>
                    ))}

                <span class="group-title" style="margin-top:4px">
                    Machine
                </span>
                <div class="list">
                    <div class="list-row">
                        <span style="flex:1">Build size</span>
                        <span class="val mono">{`${b.x}×${b.y}×${b.z}`}</span>
                    </div>
                    <a href={link("endstops", { back: "eeprom" })} class="list-row">
                        <span style="flex:1">Endstops</span>
                        <span class="val">
                            Live state
                            <Icon name="chevronRight" size={16} />
                        </span>
                    </a>
                </div>
            </div>

            <div class="col" style="gap:8px">
                <span class="cap" style="text-align:center">
                    Changes apply at once; saving needs EEPROM_SETTINGS in firmware
                </span>
                <div style="display:flex;gap:8px">
                    <button
                        class="btn btn-secondary"
                        style="width:110px"
                        onClick={() => {
                            printer.send("M501");
                            printer.readEeprom();
                            toast("Settings reverted from EEPROM");
                        }}
                    >
                        Revert
                    </button>
                    <button
                        class="btn btn-green"
                        style="flex:1;font-size:16px"
                        onClick={() => {
                            printer.send("M500");
                            toast("Saved to EEPROM");
                        }}
                    >
                        <Icon name="saveFull" size={20} />
                        Save to EEPROM
                    </button>
                </div>
            </div>
        </div>
    );
}
