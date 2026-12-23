/*
 * Runs before every test file. Timers are faked (tests move time with
 * vi.advanceTimersByTime()), the browser's WebSocket is a FakeSocket, and every
 * test starts from a fresh board and app.
 */
import { cleanup } from "@testing-library/preact";
import { afterEach, beforeEach, vi } from "vitest";
import { resetApp } from "./helpers";
import { FakeSocket } from "./mocks";

vi.hoisted(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
});

beforeEach(() => {
    FakeSocket.all = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    resetApp();
});
afterEach(() => cleanup());
