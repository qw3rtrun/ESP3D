/*
 * Wi-Fi: the mode, the network to join (with a scan), or the access point.
 * Changes apply after a restart.
 */
import { useState } from "preact/hooks";
import { backOf, ScreenProps, toast } from "../core/app";
import { board, Network } from "../core/board";
import { Section, SettingsForm, useSettings } from "../core/form";
import { Icon } from "../core/icons";
import { Header } from "../core/ui";

const NET = "network/network";
const STA = "network/sta";
const AP = "network/ap";

const isSta = (get: (g: string, n: string) => string) => get(NET, "radio mode") === "1";
const isAp = (get: (g: string, n: string) => string) => ["2", "5"].includes(get(NET, "radio mode"));

function Scanner({ pick }: { pick: (ssid: string) => void }) {
    const [nets, setNets] = useState<Network[] | null>(null);
    const [busy, setBusy] = useState(false);
    const scan = async () => {
        setBusy(true);
        try {
            setNets(await board.scan());
        } catch (e) {
            toast((e as Error).message);
        } finally {
            setBusy(false);
        }
    };
    return (
        <div class="list" aria-label="Networks">
            <button class="list-row" disabled={busy} onClick={scan}>
                <span class={busy ? "spin" : ""} style="display:grid">
                    <Icon name="refresh" size={20} style="color:var(--blue)" />
                </span>
                <span style="flex:1;color:var(--blue)">{busy ? "Scanning…" : nets ? "Scan again" : "Scan for networks"}</span>
            </button>
            {nets?.length === 0 && <span class="list-row cap">No network found</span>}
            {nets?.map((n) => (
                <button key={n.ssid} class="list-row" onClick={() => pick(n.ssid)}>
                    <Icon name="wifi" size={20} style={`color:${n.signal < 40 ? "var(--muted)" : "var(--green)"}`} />
                    <span class="ellipsis" style="flex:1">
                        {n.ssid}
                    </span>
                    <span class="cap">{n.signal}%</span>
                    {n.secure && <Icon name="lock" size={16} style="color:var(--muted)" />}
                </button>
            ))}
        </div>
    );
}

const SECTIONS: Section[] = [
    {
        title: "Wi-Fi",
        fields: [
            { group: NET, name: "radio mode", label: "Mode", hint: "sta: join a network; ap: be one; setup: ap with this page" },
            { group: NET, name: "hostname", label: "Hostname", hint: "Also <hostname>.local" },
            { group: NET, name: "radio_boot", label: "Wi-Fi on at boot" },
        ],
    },
    {
        title: "Network to join",
        fields: [
            { group: STA, name: "SSID", label: "Network (SSID)", when: isSta },
            { group: STA, name: "pwd", label: "Password", when: isSta },
            { group: STA, name: "ip mode", label: "IP address", when: isSta },
            ...(["ip", "gw", "msk", "DNS"] as const).map((name) => ({
                group: STA,
                name,
                label: { ip: "Static IP", gw: "Gateway", msk: "Mask", DNS: "DNS" }[name],
                when: (get: (g: string, n: string) => string) => isSta(get) && get(STA, "ip mode") === "0",
            })),
            { group: STA, name: "sta fallback mode", label: "If it cannot join", hint: "setup: open the setup access point", when: isSta },
            { group: STA, name: "sta fallback retry", label: "Keep retrying", hint: "Rejoin from setup mode when the network is back", when: isSta },
        ],
        extra: (set) => <Scanner pick={(ssid) => set(STA, "SSID", ssid)} />,
    },
    {
        title: "Access point",
        fields: [
            { group: AP, name: "SSID", label: "Name (SSID)", when: isAp },
            { group: AP, name: "pwd", label: "Password", hint: "8 characters or more", when: isAp },
            { group: AP, name: "ip", label: "IP address", when: isAp },
            { group: AP, name: "channel", label: "Channel", when: isAp },
        ],
    },
];

export function WifiScreen({ params }: ScreenProps) {
    const { ready, problem } = useSettings();
    return (
        <div class="screen">
            <Header title="Wi-Fi" back={backOf(params, "main")} />
            {ready ? <SettingsForm sections={SECTIONS} /> : problem}
        </div>
    );
}
