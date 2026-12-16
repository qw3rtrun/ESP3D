/*
 * Ports: the telnet and WebSocket bridges and the web page. Changes apply
 * after a restart.
 */
import { backOf, ScreenProps } from "../core/app";
import { Section, SettingsForm, useSettings } from "../core/form";
import { Header } from "../core/ui";

const on = (group: string) => (get: (g: string, n: string) => string) => get(group, "enable") === "1";

const SECTIONS: Section[] = [
    {
        title: "Telnet bridge",
        fields: [
            { group: "service/telnetp", name: "enable", label: "Telnet", hint: "Raw TCP: bytes go to the UART as they are" },
            { group: "service/telnetp", name: "port", label: "Port", when: on("service/telnetp") },
        ],
    },
    {
        title: "WebSocket bridge",
        fields: [
            { group: "service/websocketp", name: "enable", label: "WebSocket", hint: "Used by this page's terminal" },
            { group: "service/websocketp", name: "port", label: "Port", when: on("service/websocketp") },
        ],
    },
    {
        title: "Web page",
        fields: [{ group: "service/http", name: "port", label: "HTTP port", hint: "This page and /command" }],
    },
];

export function PortsScreen({ params }: ScreenProps) {
    const { ready, problem } = useSettings();
    return (
        <div class="screen">
            <Header title="Ports" back={backOf(params, "main")} />
            {ready ? (
                <SettingsForm
                    sections={SECTIONS}
                    intro={
                        <div class="tip" role="note">
                            One client has the UART at a time, over telnet or WebSocket. Neither asks for a password.
                        </div>
                    }
                />
            ) : (
                problem
            )}
        </div>
    );
}
