import { confirm, link, toast } from "@generic/core/app";
import { Icon, IconName } from "../core/icons";
import { POWER_OFF_BELOW, printer } from "../core/printer";
import { Header } from "../core/ui";

async function powerOff() {
    const ok = await confirm({
        title: "Power off the printer?",
        body: `The heaters turn off now and the printer powers off (M81) once they are below ${POWER_OFF_BELOW}°.`,
        confirmLabel: "Power off",
        danger: true,
    });
    if (!ok) return;
    printer.powerOffWhenCool();
    toast("Powering off after cool-down");
}

function cancelPowerOff() {
    printer.cancelPowerOff();
    toast("Power off cancelled");
}

/** [label, sub, icon, accent, route or action] */
type Tool = [string, string, IconName, string, string | (() => void)];

export function ToolsScreen() {
    const tools: Tool[] = [
        ["Leveling", "Guided, 5 points", "leveling", "orange", "leveling"],
        ["Endstops", "Live switch state", "endstop", "green", "endstops"],
        ["G-code", "Console & echo", "terminal", "blue", "console"],
        ["G-code groups", "Saved macros", "layers", "orange", () => toast("G-code groups are not designed yet")],
        ["Printer settings", "EEPROM values", "sliders", "green", "eeprom"],
        !printer.supports("SOFTWARE_POWER")
            ? ["Power off", "Not in this firmware", "power", "", () => toast("This firmware cannot switch the power (PSU_CONTROL)")]
            : printer.powerOffPending
              ? ["Cancel power off", `Waiting for ${POWER_OFF_BELOW}°`, "power", "orange", cancelPowerOff]
              : ["Power off", "After heaters cool", "power", "red", powerOff],
    ];
    return (
        <div class="screen">
            <Header title="Tools" back="main" />
            <div class="fill" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:12px">
                {tools.map(([label, sub, icon, accent, to]) => {
                    const inner = (
                        <>
                            <span class={`chip-icon ${accent ? "fill-" + accent : "fill-neutral"}`}>
                                <Icon name={icon} />
                            </span>
                            <span class="tile-text">
                                <span class="tile-label" style="font-size:16px">
                                    {label}
                                </span>
                                <span class="cap opt">{sub}</span>
                            </span>
                        </>
                    );
                    const bg = `tile ${accent ? `bg-${accent}-tint` : "bg-surface"}`;
                    return typeof to === "string" ? (
                        <a key={label} href={link(to, { back: "tools" })} class={bg}>
                            {inner}
                        </a>
                    ) : (
                        <button key={label} class={bg} onClick={to}>
                            {inner}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
