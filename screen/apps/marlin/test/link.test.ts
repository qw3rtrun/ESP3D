/* Printer link: G-code lines over the UART bridge's WebSocket. Port, refusals, lines, pacing, reconnects. */
import { describe, expect, it, vi } from "vitest";
import { board } from "@generic/core/board";
import { BUSY_RETRY_MS, link, OK_TIMEOUT, QUEUE_MAX, RETRY_MS } from "../src/core/link";
import { connectPrinter, flush, refusePrinter } from "./helpers";
import { FakeSocket } from "./mocks";

/** Lines received by a listener. */
function listen() {
    const lines: string[] = [];
    link.onLine((l) => lines.push(l));
    return lines;
}

describe("connecting", () => {
    it("asks the board for its WebSocket port ([ESP800]), then opens the socket", async () => {
        const ask = vi.spyOn(board, "loadInfo").mockImplementation(async () => {
            board.info = { ...board.info, webSocketPort: 8383 };
        });
        expect(link.state).toBe("off"); // offline mode until started
        expect(link.active).toBe(false);
        link.start();
        expect(link.state).toBe("connecting");
        expect(link.active).toBe(true);
        await flush();
        expect(ask).toHaveBeenCalled();
        expect(FakeSocket.last().url).toBe(`ws://${location.hostname}:8383/`);
        expect(FakeSocket.last().binaryType).toBe("arraybuffer");
        expect(link.state).toBe("connecting");
    });

    it("keeps port 8282 when the board does not say", async () => {
        vi.spyOn(board, "loadInfo").mockResolvedValue();
        link.start();
        await flush();
        expect(FakeSocket.last().url).toBe(`ws://${location.hostname}:8282/`);
    });

    it("goes online once the board gives it the UART", async () => {
        await connectPrinter();
        expect(link.state).toBe("online");
    });

    it("takes the printer's bytes as UTF-8, across frames", async () => {
        const ws = await connectPrinter();
        const lines = listen();
        const bytes = new TextEncoder().encode("echo:Température\n");
        ws.onmessage?.({ data: bytes.slice(0, 13).buffer });
        ws.onmessage?.({ data: bytes.slice(13).buffer });
        expect(lines).toEqual(["echo:Température"]);
    });

    it("reconnects after the board closes the socket", async () => {
        const ws = await connectPrinter();
        ws.drop();
        expect(link.state).toBe("offline");
        expect(link.reason).toBe("The board closed the connection");
        vi.advanceTimersByTime(RETRY_MS);
        expect(FakeSocket.all).toHaveLength(2);
        expect(link.state).toBe("connecting");
    });

    it("waits longer while another client has the UART, and says why", async () => {
        await refusePrinter("error: the UART is in use by telnet");
        expect(link.state).toBe("busy");
        expect(link.reason).toBe("the UART is in use by telnet");
        vi.advanceTimersByTime(RETRY_MS);
        expect(FakeSocket.all).toHaveLength(1);
        vi.advanceTimersByTime(BUSY_RETRY_MS - RETRY_MS);
        expect(FakeSocket.all).toHaveLength(2);
    });

    it("stops for good", async () => {
        const ws = await connectPrinter();
        link.stop();
        expect(ws.closed).toBe(true);
        expect(link.state).toBe("off");
        expect(link.active).toBe(false);
        vi.advanceTimersByTime(BUSY_RETRY_MS);
        expect(FakeSocket.all).toHaveLength(1);
    });
});

describe("lines", () => {
    it("splits frames into lines, across frames, and drops blank lines and CR", async () => {
        const ws = await connectPrinter();
        const lines = listen();
        ws.receive("ok T:20.0 /0.0\r\nech");
        ws.receive("o:busy: processing\n\n  \nX:0.00 Y:0.00\n");
        expect(lines).toEqual(["ok T:20.0 /0.0", "echo:busy: processing", "X:0.00 Y:0.00"]);
    });

    it("stops listening when asked", async () => {
        const ws = await connectPrinter();
        const lines: string[] = [];
        const off = link.onLine((l) => lines.push(l));
        off();
        ws.receive("ok\n");
        expect(lines).toEqual([]);
    });
});

describe("sending", () => {
    it("refuses commands while not online", async () => {
        expect(link.send("G28")).toBe(false);
        await refusePrinter();
        expect(link.send("G28")).toBe(false);
    });

    it("sends one command at a time, the next on ok", async () => {
        const ws = await connectPrinter();
        expect(link.send(" G28 ")).toBe(true);
        link.send("M114");
        expect(link.send("   ")).toBe(false);
        expect(ws.sent).toEqual(["G28\n"]);
        ws.receive("echo:busy: processing\n");
        expect(ws.sent).toEqual(["G28\n"]);
        ws.receive("ok\n");
        expect(ws.sent).toEqual(["G28\n", "M114\n"]);
    });

    it("tags the lines up to a quiet command's ok as quiet", async () => {
        const ws = await connectPrinter();
        const got: Array<[string, boolean]> = [];
        link.onLine((l, q) => got.push([l, q]));
        link.send("M211", true);
        link.send("M114");
        ws.receive("  M211 S1 ; ON\n  Min:  X0.00 Y0.00 Z0.00   Max:  X200.00 Y200.00 Z200.00\nok P15 B3\n");
        ws.receive("X:0.00 Y:0.00 Z:0.00 E:0.00\nok\n");
        expect(got).toEqual([
            ["  M211 S1 ; ON", true],
            ["  Min:  X0.00 Y0.00 Z0.00   Max:  X200.00 Y200.00 Z200.00", true],
            ["ok P15 B3", true],
            ["X:0.00 Y:0.00 Z:0.00 E:0.00", false],
            ["ok", false],
        ]);
        expect(link.idle).toBe(true);
    });

    it("keeps waiting while the printer says it is busy", async () => {
        const ws = await connectPrinter();
        link.send("G28");
        link.send("M114");
        vi.advanceTimersByTime(OK_TIMEOUT - 500);
        ws.receive("echo:busy: processing\n");
        vi.advanceTimersByTime(OK_TIMEOUT - 500);
        expect(ws.sent).toEqual(["G28\n"]); // the wait started over at "busy"
        vi.advanceTimersByTime(500);
        expect(ws.sent).toEqual(["G28\n", "M114\n"]);
    });

    it("sends the next command when no ok comes in time", async () => {
        const ws = await connectPrinter();
        link.send("G4 S10");
        link.send("M105");
        vi.advanceTimersByTime(OK_TIMEOUT - 1);
        expect(ws.sent).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(ws.sent).toEqual(["G4 S10\n", "M105\n"]);
    });

    it("drops commands beyond the queue limit, and all of them on a disconnect", async () => {
        const ws = await connectPrinter();
        // one in flight + QUEUE_MAX waiting
        for (let i = 0; i <= QUEUE_MAX; i++) expect(link.send(`G4 P${i}`)).toBe(true);
        expect(link.send("one too many")).toBe(false);
        ws.drop();
        vi.advanceTimersByTime(RETRY_MS);
        const ws2 = FakeSocket.last();
        ws2.accept();
        ws2.receive("ok\n");
        expect(ws2.sent).toEqual([]);
    });
});
