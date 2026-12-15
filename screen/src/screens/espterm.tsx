/*
 * ESP terminal: send [ESPxxx] commands to the ESP3D board and read its
 * answers. The terminal of ../embedded. Printer G-code has its own console.
 */
import { useEffect, useReducer, useRef } from "preact/hooks";
import { backOf, loginLink, ScreenProps } from "../core/app";
import { AuthError } from "../core/espauth";
import { addTermLines, clearTerminal, espCommands, formatAnswer, terminal } from "../core/espcmd";
import { Icon } from "../core/icons";
import { Header } from "../core/ui";

/** [command, label]: read-only commands, safe to tap. */
const CHIPS: Array<[string, string]> = [
    ["[ESP]", "Help"],
    ["[ESP420]", "Status"],
    ["[ESP800]", "Board info"],
    ["[ESP111]", "IP address"],
    ["[ESP111]ALL", "Network"],
    ["[ESP112]", "Hostname"],
];

/** Set when the board refused a command, until one goes through. */
let needLogin = false;

export function EspTermScreen({ params }: ScreenProps) {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    const input = useRef<HTMLInputElement>(null);
    const log = useRef<HTMLDivElement>(null);

    // Keep the newest line in view.
    useEffect(() => {
        const el = log.current;
        if (el) el.scrollTop = el.scrollHeight;
    });

    const send = async (cmd: string) => {
        cmd = cmd.trim();
        if (!cmd) return;
        addTermLines(`>>> ${cmd}`, "cmd");
        rerender(0);
        try {
            const answer = formatAnswer(await espCommands.send(cmd));
            needLogin = false;
            addTermLines(answer, /^Invalid Command|"status":\s*"error"/m.test(answer) ? "warn" : "ok");
        } catch (e) {
            needLogin = e instanceof AuthError;
            addTermLines(needLogin ? "Log in to send commands" : (e as Error).message, "warn");
        }
        rerender(0);
    };

    // Read the field itself: Enter can arrive before a re-render.
    const sendTyped = () => {
        const el = input.current;
        if (!el) return;
        const cmd = el.value;
        el.value = "";
        send(cmd);
    };

    return (
        <div class="screen">
            <Header title="ESP terminal" back={backOf(params, "esp")}>
                <button
                    class="text-btn"
                    onClick={() => {
                        clearTerminal();
                        rerender(0);
                    }}
                >
                    Clear
                </button>
            </Header>

            <div ref={log} class="fill console-log scroll" role="log" aria-live="polite">
                {terminal.lines.length === 0 && <span style="color:var(--muted)">Type an [ESPxxx] command, or tap one below. [ESP] lists them all.</span>}
                {terminal.lines.map((l, i) => (
                    <span key={i} style={`color:var(--log-${l.kind})`}>
                        {l.text}
                    </span>
                ))}
            </div>

            {needLogin ? (
                <a href={loginLink("user")} class="btn btn-blue">
                    <Icon name="lock" size={20} />
                    Log in to send commands
                </a>
            ) : (
                <div class="grid-3">
                    {CHIPS.map(([cmd, label]) => (
                        <button
                            key={cmd}
                            onClick={() => send(cmd)}
                            style="height:52px;border-radius:14px;background:var(--surface);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px"
                        >
                            <span class="mono" style="font-size:13px;color:var(--orange)">
                                {cmd}
                            </span>
                            <span class="micro">{label}</span>
                        </button>
                    ))}
                </div>
            )}

            <div style="display:flex;gap:8px">
                <label style="flex:1;height:56px;border-radius:18px;background:var(--surface);border:1px solid var(--line-strong);display:flex;align-items:center;gap:8px;padding:0 14px">
                    <span class="mono" style="color:var(--orange)">
                        &gt;
                    </span>
                    <input
                        ref={input}
                        aria-label="ESP command"
                        onKeyDown={(e) => e.key === "Enter" && sendTyped()}
                        placeholder="Type a command, e.g. [ESP420]"
                        autocomplete="off"
                        autocapitalize="off"
                        spellcheck={false}
                        style="flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--text);font-family:var(--font-mono);font-size:15px"
                    />
                </label>
                <button aria-label="Send command" class="btn btn-orange" style="width:56px" onClick={sendTyped}>
                    <Icon name="send" />
                </button>
            </div>
        </div>
    );
}

/** Forget the log and the login prompt, e.g. between tests. */
export function resetTerminal() {
    clearTerminal();
    needLogin = false;
}
