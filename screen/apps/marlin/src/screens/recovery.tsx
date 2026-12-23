/*
 * Power-loss recovery. With it on (M413 S1), Marlin saves where a print is
 * and can pick it up after a power loss: M1000 resumes, M1000 C forgets it.
 * It does not tell the host what it saved, so this page offers both and the
 * printer's own reports take over once it prints again.
 */
import { backOf, confirm, go, link, ScreenProps } from "@generic/core/app";
import { Icon } from "../core/icons";
import { printer } from "../core/printer";
import { Empty, Header } from "../core/ui";

async function discard() {
    const ok = await confirm({
        title: "Discard the unfinished print?",
        body: "The position the printer saved is deleted and the print cannot be resumed.",
        confirmLabel: "Discard",
        danger: true,
    });
    if (!ok) return;
    printer.discardRecovery();
    go("main");
}

export function RecoveryScreen({ params }: ScreenProps) {
    const back = backOf(params, "main");
    const on = printer.options.autosave;
    if (printer.machine.recovery === false) {
        return (
            <div class="screen">
                <Header title="Recovery" back={back} />
                <Empty icon="zap" title="No power-loss recovery">
                    This printer's firmware is built without it (POWER_LOSS_RECOVERY)
                </Empty>
            </div>
        );
    }
    return (
        <div class="screen">
            <Header title="Recovery" back={back} />

            <div class="fill" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center">
                <span style="width:84px;height:84px;border-radius:42px;background:var(--orange-tint-2);color:var(--orange);display:grid;place-items:center">
                    <Icon name="zap" size={40} />
                </span>
                <span style="font-size:24px;font-weight:700;letter-spacing:-0.01em">After a power loss</span>
                <span class="opt" style="font-size:14px;color:var(--muted);line-height:1.45;max-width:300px">
                    If the power went off during a print, the printer may have saved where it stopped and can pick up from there.
                </span>
                <span class="cap">
                    Power-loss recovery is {on ? "on" : "off"} ·{" "}
                    <a href={link("tuning")} class="text-btn" style="display:inline">
                        change
                    </a>
                </span>
            </div>

            <button
                class="btn btn-orange"
                disabled={printer.job !== null}
                onClick={() => {
                    printer.resumeRecovery();
                    go("printing");
                }}
            >
                <Icon name="play" size={20} />
                Resume print
            </button>
            <div class="row-2">
                <a href={link("main")} class="btn btn-sm btn-secondary">
                    Not now
                </a>
                <button class="btn btn-sm btn-danger" onClick={discard}>
                    Discard
                </button>
            </div>
        </div>
    );
}
