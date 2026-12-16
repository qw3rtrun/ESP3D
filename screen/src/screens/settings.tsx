/*
 * Settings: the screen's own options (sounds, power off, language). The
 * printer's settings (EEPROM) are under Tools > Printer settings.
 */
import { backOf, ScreenProps, toast } from "../core/app";
import { Icon } from "../core/icons";
import { printer } from "../core/printer";
import { Header, Toggle } from "../core/ui";

type ToggleKey = "warnSound" | "finishSound" | "autoOff";

const TOGGLES: Array<[ToggleKey, string, string]> = [
    ["warnSound", "Warning sound", "Beep on errors and alerts"],
    ["finishSound", "Finish sound", "Beep when a print ends"],
    ["autoOff", "Auto power off", "After a print, needs the power module"],
];

export function SettingsScreen({ params }: ScreenProps) {
    const o = printer.options;
    return (
        <div class="screen">
            <Header title="Settings" back={backOf(params, "main")} />

            <div class="fill" style="display:flex;flex-direction:column;gap:10px">
                <span class="group-title">Screen</span>
                <div class="list">
                    {TOGGLES.map(([k, label, sub]) => (
                        <div key={k} class="list-row">
                            <span class="col" style="flex:1;gap:1px">
                                <span>{label}</span>
                                <span class="micro opt">{sub}</span>
                            </span>
                            <Toggle on={o[k]} label={label} size="sm" onClick={() => printer.setOption(k, !o[k])} />
                        </div>
                    ))}
                    <button class="list-row" onClick={() => toast("Language is not designed yet")}>
                        <span style="flex:1">Language</span>
                        <span class="val">
                            {o.language}
                            <Icon name="chevronRight" size={16} />
                        </span>
                    </button>
                </div>
                <span class="cap" style="text-align:center;margin-top:4px">
                    The printer's own settings are under Tools › Printer settings
                </span>
            </div>
        </div>
    );
}
