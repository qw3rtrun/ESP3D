/*
 * Security: the passwords of the web page and /command, and the session
 * timeout. The bridges themselves have no login.
 */
import { backOf, link, ScreenProps } from "../core/app";
import { sessionLabel, useSession } from "../core/espauth";
import { Section, SettingsForm, useSettings } from "../core/form";
import { Icon } from "../core/icons";
import { Header } from "../core/ui";

const SEC = "security/security";

const SECTIONS: Section[] = [
    {
        title: "Passwords",
        fields: [
            { group: SEC, name: "adm pwd", label: "Admin password", hint: "Settings, update, restart" },
            { group: SEC, name: "user pwd", label: "User password", hint: "Status and commands that only read" },
        ],
    },
    {
        title: "Session",
        fields: [{ group: SEC, name: "session timeout", label: "Timeout (minutes)", hint: "0: never" }],
    },
];

export function SecurityScreen({ params }: ScreenProps) {
    const s = useSession();
    const { ready, problem } = useSettings();
    return (
        <div class="screen">
            <Header title="Security" back={backOf(params, "main")} />
            <a href={link("login", { back: params.has("back") ? `security?${params}` : "security" })} class="list" style="padding:0 16px">
                <span class="list-row">
                    <Icon name="lock" size={20} style="color:var(--muted)" />
                    <span style="flex:1">Account</span>
                    <span class="val">
                        {sessionLabel(s)}
                        <Icon name="chevronRight" size={16} />
                    </span>
                </span>
            </a>
            {ready ? (
                <SettingsForm
                    sections={SECTIONS}
                    intro={
                        <div class="tip" role="note">
                            Telnet and WebSocket bridges have no login: keep them on a trusted network.
                        </div>
                    }
                />
            ) : (
                problem
            )}
        </div>
    );
}
