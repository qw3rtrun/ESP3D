/*
 * The board's stand-ins come from generic's tests (generic/test/mocks.ts):
 * /command answered by the simulated firmware, /login, /updatefw. Here: the
 * WebSocket of the UART bridge, played as the printer behind it.
 */
export { MockEspAuth, MockEspCommands, MockEspFirmware, newSimBoard } from "../../generic/test/mocks";

/**
 * Stand-in for the browser's WebSocket, installed as the global one by
 * test/setup.ts. Tests play the board and the printer: accept() opens it (the
 * board gave it the UART), receive() is text the printer prints (a binary
 * frame, as the bridge sends UART bytes), refuse() is the board's refusal (one
 * text frame, then closed), drop() closes it from the board's side. sent holds
 * what the page sent, as text.
 */
export class FakeSocket {
    static all: FakeSocket[] = [];
    static last(): FakeSocket {
        const ws = FakeSocket.all[FakeSocket.all.length - 1];
        if (!ws) throw new Error("no socket opened");
        return ws;
    }

    binaryType = "blob";
    sent: string[] = [];
    closed = false;
    onopen: ((e: object) => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: ((e: object) => void) | null = null;

    constructor(readonly url: string) {
        FakeSocket.all.push(this);
    }

    send(data: Uint8Array | string) {
        this.sent.push(typeof data === "string" ? data : new TextDecoder().decode(data));
    }

    close() {
        this.closed = true;
    }

    accept() {
        this.onopen?.({});
    }

    receive(text: string) {
        this.onmessage?.({ data: new TextEncoder().encode(text).buffer });
    }

    refuse(reason = "error: another client is already connected") {
        this.onmessage?.({ data: reason });
        this.drop();
    }

    drop() {
        this.closed = true;
        this.onclose?.({});
    }
}
