/* Serial terminal: connect, bytes both ways, line endings, hex, refusal, leaving. */
import { fireEvent, screen } from "@testing-library/preact";
import { act } from "preact/test-utils";
import { describe, expect, it } from "vitest";
import { button, byLabel, cmds, flush, h1, nav, renderApp } from "../helpers";
import { FakeSocket } from "../mocks";

const lines = () => [...document.querySelectorAll(".console-log span")].map((s) => s.textContent);
const input = () => byLabel("Send to the UART") as HTMLInputElement;
const connection = () => screen.getByRole("status", { name: "Connection" }).textContent;

async function connect(): Promise<FakeSocket> {
    renderApp("serial");
    await flush();
    fireEvent.click(button("Connect"));
    const ws = FakeSocket.last();
    act(() => ws.accept());
    return ws;
}

function type(text: string) {
    input().value = text;
    fireEvent.keyDown(input(), { key: "Enter" });
}

describe("Serial terminal", () => {
    it("connects to the WebSocket bridge", async () => {
        renderApp("serial?back=main");
        await flush();
        expect(h1()).toBe("Terminal");
        expect(connection()).toBe("Not connected");
        expect(input().disabled).toBe(true);
        fireEvent.click(button("Connect"));
        expect(FakeSocket.last().url).toBe(`ws://${location.hostname}:8282/`);
        expect(connection()).toBe("Connecting…");
        act(() => FakeSocket.last().accept());
        expect(connection()).toBe("Connected");
        expect(lines()).toEqual(["--- connected"]);
    });

    it("sends typed lines with LF by default, CRLF when chosen", async () => {
        const ws = await connect();
        type("M115");
        fireEvent.click(screen.getByRole("radio", { name: "CRLF" }));
        type("AT");
        expect(ws.text()).toEqual(["M115\n", "AT\r\n"]);
        expect(input().value).toBe("");
        expect(localStorage.getItem("serial.lineEnd")).toBe("\r\n");
    });

    it("shows what the UART sends, joining split lines", async () => {
        const ws = await connect();
        const enc = new TextEncoder();
        act(() => ws.receive(enc.encode("ok T:2")));
        act(() => ws.receive(enc.encode("1.0\r\nsecond\n")));
        expect(lines()).toEqual(["--- connected", "ok T:21.0", "second"]);
    });

    it("shows bytes in hex", async () => {
        const ws = await connect();
        type("\\x1b");
        act(() => ws.receive(new Uint8Array([0x06])));
        fireEvent.click(screen.getByRole("switch", { name: "Hex" }));
        expect(lines()).toEqual(["--- connected", "> 1b 0a", "< 06"]);
    });

    it("says when the board refuses because the UART is taken", async () => {
        const ws = await connect();
        act(() => ws.receive("error: the UART is in use by telnet"));
        act(() => ws.drop());
        expect(connection()).toBe("Refused");
        expect(screen.getByText("the UART is in use by telnet")).toBeTruthy();
        expect(button("Connect")).toBeTruthy();
    });

    it("disconnects on leaving and keeps the log", async () => {
        const ws = await connect();
        act(() => ws.receive(new TextEncoder().encode("hello\n")));
        nav("main");
        expect(ws.closed).toBe(true);
        nav("serial");
        await flush();
        expect(lines()).toContain("hello");
        fireEvent.click(button("Clear"));
        expect(lines()[0]).toMatch(/^Connect, then type below/);
    });

    it("sends nothing to the UART through /command", async () => {
        await connect();
        type("G28");
        expect(cmds().sent.some((c) => c.includes("G28"))).toBe(false);
    });

    it("points to Ports when the WebSocket bridge is off", async () => {
        cmds().sim.setting("service/websocketp", "enable").V = "0";
        cmds().sim.boot(); // it applies at the restart
        renderApp("serial");
        await flush();
        expect(screen.getByText("The WebSocket bridge is off")).toBeTruthy();
        expect(screen.getByText("Turn it on in Ports").getAttribute("href")).toBe("#/ports?back=serial");
    });
});
