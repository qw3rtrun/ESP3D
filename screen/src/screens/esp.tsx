/*
 * ESP3D settings: the board that serves this page. Hub for what the fallback
 * page in ../embedded does (files on the ESP, firmware update), for Wi-Fi, and
 * for About this screen.
 */
import { backOf, link, ScreenProps } from "../core/app";
import { Icon, IconName } from "../core/icons";
import { sessionLabel, useSession } from "../core/espauth";
import { printer } from "../core/printer";
import { Header, Stat } from "../core/ui";

interface RowProps {
    icon: IconName;
    label: string;
    value: string;
}

function RowBody({ icon, label, value }: RowProps) {
    return (
        <>
            <Icon name={icon} size={20} style="color:var(--muted)" />
            <span style="flex:1">{label}</span>
            <span class="val">
                {value}
                <Icon name="chevronRight" size={16} />
            </span>
        </>
    );
}

/** Row that opens a sub-screen, which comes back here. */
function LinkRow({ to, ...body }: RowProps & { to: string }) {
    return (
        <a href={link(to, { back: "esp" })} class="list-row" style="gap:12px">
            <RowBody {...body} />
        </a>
    );
}

export function EspScreen({ params }: ScreenProps) {
    const e = printer.esp;
    const w = printer.wifi;
    const s = useSession();
    return (
        <div class="screen">
            <Header title="ESP3D settings" back={backOf(params, "main")} />

            <div class="fill" style="display:flex;flex-direction:column;gap:10px">
                <div class="card" style="gap:14px">
                    <div style="display:flex;align-items:center;gap:12px">
                        <span class="fill-green" style="width:48px;height:48px;border-radius:14px;display:grid;place-items:center">
                            <Icon name="wifi" size={24} />
                        </span>
                        <span class="col" style="gap:2px;flex:1">
                            <span style="font-size:17px;font-weight:600">{e.hostname}</span>
                            <span class="cap">ESP3D v{e.version}</span>
                        </span>
                    </div>
                    <div class="grid-2">
                        <Stat k="IP address" v={w.connected ? w.ip : "—"} />
                        <Stat k="Flash FS" v={e.flashFs} />
                    </div>
                </div>

                <span class="group-title" style="margin-top:4px">
                    Network
                </span>
                <div class="list">
                    <LinkRow to="network" icon="wifi" label="Wi-Fi" value={w.connected ?? "Not connected"} />
                </div>

                <span class="group-title" style="margin-top:4px">
                    Access
                </span>
                <div class="list">
                    <LinkRow to="login" icon="lock" label="Login" value={sessionLabel(s)} />
                </div>

                <span class="group-title" style="margin-top:4px">
                    Board
                </span>
                <div class="list">
                    <LinkRow to="espfiles" icon="folder" label="ESP files" value={e.flashFs} />
                    <LinkRow to="espterm" icon="terminal" label="Terminal" value="[ESPxxx]" />
                    <LinkRow to="espupdate" icon="download" label="Firmware update" value={e.webUpdate ? `v${e.version}` : "Off"} />
                </div>

                <span class="group-title" style="margin-top:4px">
                    Screen
                </span>
                <div class="list">
                    <LinkRow to="about" icon="info" label="About this screen" value={printer.machine.screenVersion} />
                </div>
            </div>
        </div>
    );
}
