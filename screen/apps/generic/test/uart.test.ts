/* The bridge's WebSocket: states, bytes both ways, refusal, encoding. */
import { describe, expect, it } from "vitest";
import { encodeLine, hex, UartLink } from "../src/core/uart";
import { FakeSocket } from "./mocks";

const open = () => {
    const link = new UartLink();
    link.open(8282, "10.0.0.5");
    return { link, ws: FakeSocket.last() };
};

describe("UART link", () => {
    it("connects to the bridge's port, binary", () => {
        const { link, ws } = open();
        expect([ws.url, ws.binaryType, link.state]).toEqual(["ws://10.0.0.5:8282/", "arraybuffer", "connecting"]);
        ws.accept();
        expect(link.state).toBe("open");
    });

    it("passes bytes both ways and counts them", () => {
        const { link, ws } = open();
        const got: number[][] = [];
        link.onData((b) => got.push([...b]));
        expect(link.send(new Uint8Array([1]))).toBe(false); // not open yet
        ws.accept();
        expect(link.send(new Uint8Array([0x41, 0x0a]))).toBe(true);
        ws.receive(new Uint8Array([0x4f, 0x4b]));
        expect(ws.sent.map((b) => [...b])).toEqual([[0x41, 0x0a]]);
        expect(got).toEqual([[0x4f, 0x4b]]);
        expect([link.bytesOut, link.bytesIn]).toEqual([2, 2]);
    });

    it("takes a text frame as the board's refusal", () => {
        const { link, ws } = open();
        ws.accept();
        ws.receive("error: the UART is in use by telnet");
        ws.drop();
        expect([link.state, link.reason]).toEqual(["refused", "the UART is in use by telnet"]);
    });

    it("says why it closed", () => {
        const a = open();
        a.ws.drop();
        expect([a.link.state, a.link.reason]).toEqual(["closed", "No answer from the board"]);
        const b = open();
        b.ws.accept();
        b.ws.drop();
        expect(b.link.reason).toBe("The board closed the connection");
    });

    it("closes on request and ignores the old socket", () => {
        const { link, ws } = open();
        ws.accept();
        link.close();
        expect([ws.closed, link.state]).toEqual([true, "off"]);
        ws.drop();
        expect(link.state).toBe("off");
    });
});

describe("encoding", () => {
    it("adds the line ending and sends \\xNN as a byte", () => {
        expect([...encodeLine("AT", "\r\n")]).toEqual([0x41, 0x54, 0x0d, 0x0a]);
        expect([...encodeLine("\\x1b[0m", "")]).toEqual([0x1b, 0x5b, 0x30, 0x6d]);
        expect([...encodeLine("é", "")]).toEqual([0xc3, 0xa9]);
    });

    it("shows bytes in hex", () => {
        expect(hex(new Uint8Array([0, 0x0d, 0xff]))).toBe("00 0d ff");
    });
});
