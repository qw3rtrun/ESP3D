/* UART: speed, framing and pins. Applied at once, no restart. */
import { backOf, ScreenProps } from "../core/app";
import { Section, SettingsForm, useSettings } from "../core/form";
import { Header } from "../core/ui";

const SECTIONS: Section[] = [
    {
        title: "UART",
        fields: [
            { group: "uart/uart", name: "baud", label: "Baud rate" },
            { group: "uart/uart", name: "framing", label: "Framing", hint: "Data bits, parity, stop bits" },
            { group: "uart/uart", name: "pins", label: "Pins", hint: "GPIO15/13 frees the USB serial chip's pins" },
        ],
    },
];

export function UartScreen({ params }: ScreenProps) {
    const { ready, problem } = useSettings();
    return (
        <div class="screen">
            <Header title="UART" back={backOf(params, "main")} />
            {ready ? (
                <SettingsForm
                    sections={SECTIONS}
                    intro={
                        <div class="tip" role="note">
                            Changes apply at once; a connected client stays connected.
                        </div>
                    }
                />
            ) : (
                problem
            )}
        </div>
    );
}
