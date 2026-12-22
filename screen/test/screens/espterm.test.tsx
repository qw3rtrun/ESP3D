/* Commands: chips, typed commands, answers, errors, login, clear. */
import { fireEvent, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { AuthError } from "../../src/core/espauth";
import { espCommands } from "../../src/core/espcmd";
import { button, byLabel, flush, h1, nav, renderApp } from "../helpers";

const lines = () => [...document.querySelectorAll(".console-log span")].map((s) => s.textContent);
const field = () => byLabel("ESP command") as HTMLInputElement;

async function type(cmd: string, how: "enter" | "button" = "enter") {
    field().value = cmd;
    if (how === "enter") fireEvent.keyDown(field(), { key: "Enter" });
    else fireEvent.click(byLabel("Send command"));
    await flush();
}

describe("ESP terminal", () => {
    it("opens from Home", async () => {
        renderApp("main");
        await flush();
        expect(screen.getByText("Commands").closest("a")!.getAttribute("href")).toBe("#/espterm?back=main");
        nav("espterm?back=main");
        expect(h1()).toBe("Commands");
        expect(byLabel("Back").getAttribute("href")).toBe("#/main");
        expect(lines()[0]).toMatch(/^Type an \[ESPxxx\] command/);
    });

    it("sends a chip's command and shows the answer", async () => {
        renderApp("espterm");
        fireEvent.click(button(/^\[ESP\]\s*Help/));
        await flush();
        expect(lines().slice(0, 2)).toEqual([">>> [ESP]", "[ESP] (id) - display this help"]);
        expect(lines()[lines().length - 1]).toMatch(/^\[ESP903\]/);
    });

    it("sends a typed command with Enter or the button, and empties the field", async () => {
        renderApp("espterm");
        await type("  [ESP111]  ");
        expect(field().value).toBe("");
        await type("[ESP111]ALL", "button");
        expect(lines()).toEqual([
            ">>> [ESP111]",
            "192.168.1.57",
            ">>> [ESP111]ALL",
            "{",
            '  "ip": "192.168.1.57",',
            // NetConfig::localGW() answers the station's own IP
            '  "gw": "192.168.1.57",',
            '  "msk": "255.255.255.0",',
            '  "dns": "192.168.1.1"',
            "}",
        ]);
    });

    it("ignores an empty command", async () => {
        const send = vi.spyOn(espCommands, "send");
        renderApp("espterm");
        await type("   ");
        expect(send).not.toHaveBeenCalled();
    });

    it("colours commands, answers and errors", async () => {
        renderApp("espterm");
        await type("[ESP999]");
        await type("G28");
        const spans = [...document.querySelectorAll(".console-log span")] as HTMLElement[];
        expect(spans.map((s) => [s.textContent, s.style.color])).toEqual([
            [">>> [ESP999]", "var(--log-cmd)"],
            ["Invalid Command", "var(--log-warn)"],
            [">>> G28", "var(--log-cmd)"],
            ["error: only [ESPxxx] commands are accepted", "var(--log-warn)"],
        ]);
    });

    it("keeps the log when leaving and coming back, and clears it", async () => {
        renderApp("espterm");
        await type("[ESP111]");
        nav("status");
        nav("espterm");
        expect(lines()).toContain("192.168.1.57");
        fireEvent.click(button("Clear"));
        expect(lines()[0]).toMatch(/^Type an \[ESPxxx\] command/);
    });

    it("offers a login when the board refuses, until a command goes through", async () => {
        const send = vi.spyOn(espCommands, "send").mockRejectedValueOnce(new AuthError());
        renderApp("espterm?back=main");
        await type("[ESP420]");
        expect(lines()).toContain("Log in to send commands");
        const login = screen.getByText("Log in to send commands", { selector: "a" });
        expect(login.getAttribute("href")).toBe("#/login?back=espterm%3Fback%3Dmain&as=user");
        expect(screen.queryByRole("button", { name: /Help/ })).toBeNull();
        await type("[ESP111]");
        expect(send).toHaveBeenCalledTimes(2);
        expect(button(/Help/)).toBeTruthy();
    });

    it("shows a board that does not answer", async () => {
        vi.spyOn(espCommands, "send").mockRejectedValueOnce(new Error("Failed to fetch"));
        renderApp("espterm");
        await type("[ESP420]");
        expect(lines()).toEqual([">>> [ESP420]", "Failed to fetch"]);
    });
});
