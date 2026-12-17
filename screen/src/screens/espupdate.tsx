/*
 * Firmware update: pick a .bin (or .bin.gz), send it, wait for the restart,
 * reload. The image must fit in the free sketch space ([ESP420] "size for
 * update"), which the board checks.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { backOf, confirm, loginLink, ScreenProps, toast } from "../core/app";
import { board } from "../core/board";
import { AuthError } from "../core/espauth";
import { espFirmware, RESTART_SECONDS } from "../core/espfw";
import { fileSize } from "../core/html";
import { Icon } from "../core/icons";
import { Empty, Header, ProgressBar, Step } from "../core/ui";

type Phase = { kind: "idle" } | { kind: "sending"; pct: number } | { kind: "restarting"; left: number };

function Current() {
    const e = board.info;
    return (
        <div class="card" style="flex-direction:row;align-items:center;gap:12px">
            <span class="fill-blue" style="width:48px;height:48px;border-radius:14px;display:grid;place-items:center">
                <Icon name="download" size={24} />
            </span>
            <span class="col" style="gap:2px">
                <span style="font-size:17px;font-weight:600">ESP3D v{e.version}</span>
                <span class="cap">Running on {e.hostname || location.hostname}</span>
            </span>
        </div>
    );
}

function Restarting({ left }: { left: number }) {
    return (
        <div class="fill card" style="align-items:center;justify-content:center;gap:10px;text-align:center" role="status" aria-label="Restarting">
            <span class="spin" style="color:var(--blue)">
                <Icon name="refresh" size={32} />
            </span>
            <span style="font-size:18px;font-weight:600">Restarting the board</span>
            <span class="cap">This page reloads in {left} s</span>
        </div>
    );
}

export function EspUpdateScreen({ params }: ScreenProps) {
    const [file, setFile] = useState<File | null>(null);
    const [phase, setPhase] = useState<Phase>({ kind: "idle" });
    const [error, setError] = useState("");
    const [needLogin, setNeedLogin] = useState(false);
    const picker = useRef<HTMLInputElement>(null);
    useEffect(() => void board.loadInfo(), []);

    // Count down while the board restarts, then reload the page.
    useEffect(() => {
        if (phase.kind !== "restarting") return;
        if (phase.left <= 0) return espFirmware.reload();
        const timer = setTimeout(() => setPhase({ kind: "restarting", left: phase.left - 1 }), 1000);
        return () => clearTimeout(timer);
    }, [phase]);

    const pick = (f: File | undefined) => {
        if (!f) return;
        if (!/\.bin(\.gz)?$/i.test(f.name)) return toast("Choose a .bin or .bin.gz firmware file");
        setFile(f);
        setError("");
    };

    const start = async () => {
        if (!file) return;
        const ok = await confirm({
            title: "Update the ESP firmware?",
            body: `${file.name} replaces ESP3D v${board.info.version}. Keep the board powered until it restarts.`,
            confirmLabel: "Update",
        });
        if (!ok) return;
        setError("");
        setNeedLogin(false);
        setPhase({ kind: "sending", pct: 0 });
        try {
            const status = await espFirmware.update(file, (pct) => setPhase({ kind: "sending", pct }));
            if (status !== "ok") throw new Error(`Update failed: ${status}`);
            setPhase({ kind: "restarting", left: RESTART_SECONDS });
        } catch (e) {
            setNeedLogin(e instanceof AuthError);
            setError(e instanceof AuthError ? "Only admin can update the firmware" : (e as Error).message);
            setPhase({ kind: "idle" });
        }
    };

    if (board.info.version && !board.info.webUpdate) {
        return (
            <div class="screen">
                <Header title="Firmware update" back={backOf(params, "main")} />
                <Current />
                <Empty icon="download" title="No room for an update">
                    The flash has no room for a new image next to this one (512 KB boards): flash it over serial.
                </Empty>
            </div>
        );
    }

    const busy = phase.kind !== "idle";
    return (
        <div class="screen">
            <Header title="Firmware update" back={busy ? undefined : backOf(params, "main")} />
            <Current />

            {phase.kind === "restarting" ? (
                <Restarting left={phase.left} />
            ) : (
                <div class="fill" style="display:flex;flex-direction:column;gap:10px">
                    <div class="card">
                        <span style="font-size:15px;font-weight:600">How to update</span>
                        <Step n={1}>Get the firmware.bin built for this board</Step>
                        <Step n={2}>Choose it below and tap Update</Step>
                        <Step n={3}>The board restarts and this page reloads</Step>
                    </div>

                    {file && (
                        <div class="card" style="flex-direction:row;align-items:center;gap:12px">
                            <Icon name="note" size={22} style="color:var(--blue)" />
                            <span class="col" style="flex:1;min-width:0;gap:2px">
                                <span class="ellipsis" style="font-size:15px;font-weight:600">
                                    {file.name}
                                </span>
                                <span class="cap">{fileSize(file.size)}</span>
                            </span>
                        </div>
                    )}

                    {error && (
                        <span role="alert" style="color:var(--red);font-size:14px;padding:0 4px">
                            {error}
                        </span>
                    )}
                    {needLogin && (
                        <a href={loginLink("admin")} class="btn btn-secondary">
                            <Icon name="lock" size={20} />
                            Log in as admin
                        </a>
                    )}
                </div>
            )}

            {phase.kind === "sending" && (
                <div class="card" style="gap:8px;padding:12px 14px" role="progressbar" aria-label="Update progress" aria-valuenow={Math.round(phase.pct)}>
                    <div style="display:flex;justify-content:space-between;gap:12px">
                        <span style="font-size:14px">Sending firmware · keep the board powered</span>
                        <span class="mono" style="font-size:13px">
                            {Math.round(phase.pct)}%
                        </span>
                    </div>
                    <ProgressBar pct={phase.pct} color="var(--blue)" />
                </div>
            )}
            {phase.kind === "restarting" && (
                <button class="btn btn-secondary" onClick={() => espFirmware.reload()}>
                    <Icon name="refresh" size={20} />
                    Reload now
                </button>
            )}
            {phase.kind === "idle" && (
                <div class="row-2">
                    <button class="btn btn-secondary" onClick={() => picker.current?.click()}>
                        <Icon name="folder" size={20} />
                        {file ? "Change file" : "Choose file"}
                    </button>
                    <button class="btn btn-blue" disabled={!file} onClick={start}>
                        <Icon name="arrowUp" size={20} />
                        Update
                    </button>
                </div>
            )}
            <input
                ref={picker}
                type="file"
                accept=".bin,.gz"
                hidden
                aria-label="Firmware file"
                onChange={(e) => {
                    const input = e.currentTarget;
                    pick(input.files?.[0]);
                    input.value = "";
                }}
            />
        </div>
    );
}
