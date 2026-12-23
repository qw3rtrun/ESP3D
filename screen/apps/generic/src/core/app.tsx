/*
 * App shell: hash router, app-wide toast, confirm and ask sheets.
 *
 * Screens are components that receive the route's query string as `params`.
 * The whole tree re-renders whenever one of its models changes (the board
 * model and the UART link by default); Preact's diff keeps that cheap and preserves focus and taps.
 */
import { ComponentType } from "preact";
import { useEffect, useReducer, useState } from "preact/hooks";
import { Icon } from "./icons";
import { board } from "./board";
import { uart } from "./uart";

export interface ScreenProps {
    params: URLSearchParams;
}

export type ScreenComponent = ComponentType<ScreenProps>;

/** "#/wifi?back=main" for route "wifi" and params {back: "main"}. */
export function link(route: string, params: Record<string, string> = {}): string {
    const q = new URLSearchParams(params).toString();
    return `#/${route}${q ? "?" + q : ""}`;
}

export function go(route: string, params: Record<string, string> = {}) {
    location.hash = link(route, params);
}

/** Parent route: ?back=... overrides the screen's default. */
export function backOf(params: URLSearchParams, fallback: string): string {
    return params.get("back") || fallback;
}

export function currentRoute(): { name: string; query: string } {
    const [name, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
    return { name, query };
}

/** Link to the login screen that comes back to the current route afterwards. */
export function loginLink(as: "admin" | "user" = "admin"): string {
    const { name, query } = currentRoute();
    return link("login", { back: name + (query ? "?" + query : ""), as });
}

// ------------------------------------------------------------ overlays

interface ConfirmOptions {
    title: string;
    body?: string;
    confirmLabel: string;
    danger?: boolean;
}

interface AskOptions extends ConfirmOptions {
    /** Placeholder of the text field */
    placeholder?: string;
}

interface Dialog extends AskOptions {
    /** Shows a text field; the sheet then resolves with its text. */
    input: boolean;
    resolve: (ok: boolean) => void;
}

let toastText = "";
let toastTimer = 0;
let dialog: Dialog | null = null;
let dialogText = "";
const overlayListeners = new Set<() => void>();
const notify = () => overlayListeners.forEach((fn) => fn());

export function toast(text: string) {
    toastText = text;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
        toastText = "";
        notify();
    }, 2400);
    notify();
}

export function confirm(options: ConfirmOptions): Promise<boolean> {
    dialog?.resolve(false);
    return new Promise((resolve) => {
        dialog = { ...options, input: false, resolve };
        notify();
    });
}

/** Sheet with a text field. Resolves with the trimmed text, or null on Cancel. */
export function ask(options: AskOptions): Promise<string | null> {
    dialog?.resolve(false);
    dialogText = "";
    return new Promise((resolve) => {
        dialog = { ...options, input: true, resolve: (ok) => resolve(ok ? dialogText.trim() : null) };
        notify();
    });
}

function closeDialog(ok: boolean) {
    const d = dialog;
    dialog = null;
    d?.resolve(ok);
    notify();
}

function Sheet({ d }: { d: Dialog }) {
    const blank = d.input && !dialogText.trim();
    return (
        <div class="backdrop" onClick={(e) => e.target === e.currentTarget && closeDialog(false)}>
            <div class="sheet" role="alertdialog" aria-modal="true" aria-label={d.title}>
                <span class="sheet-title">{d.title}</span>
                {d.body && <span class="sheet-body">{d.body}</span>}
                {d.input && (
                    <input
                        class="sheet-input"
                        aria-label={d.placeholder || d.title}
                        placeholder={d.placeholder}
                        value={dialogText}
                        ref={(el) => el?.focus()}
                        onInput={(e) => {
                            dialogText = e.currentTarget.value;
                            notify();
                        }}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.value.trim() && closeDialog(true)}
                        autocomplete="off"
                        spellcheck={false}
                    />
                )}
                <div class="row-2">
                    <button class="btn btn-secondary" onClick={() => closeDialog(false)}>
                        Cancel
                    </button>
                    <button class={`btn ${d.danger ? "btn-red" : "btn-green"}`} disabled={blank} onClick={() => closeDialog(true)}>
                        <Icon name={d.danger ? "trash" : "check"} size={18} />
                        {d.confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}

// --------------------------------------------------------------- shell

/** What the shell re-renders on: anything with subscribe(fn) returning an unsubscribe. */
export interface Model {
    subscribe(fn: () => void): () => void;
}

/** models: what to re-render on, by default the board and the UART link (another app adds its own). */
export function App({ routes, home, models = [board, uart] }: { routes: Record<string, ScreenComponent>; home: string; models?: Model[] }) {
    const [route, setRoute] = useState(currentRoute);
    const [, bump] = useReducer((n: number) => n + 1, 0);
    const rerender = () => bump(0);

    useEffect(() => {
        const onHash = () => {
            if (dialog) closeDialog(false);
            setRoute(currentRoute());
        };
        addEventListener("hashchange", onHash);
        overlayListeners.add(rerender);
        const offs = models.map((m) => m.subscribe(rerender));
        return () => {
            removeEventListener("hashchange", onHash);
            overlayListeners.delete(rerender);
            offs.forEach((off) => off());
        };
    }, []);

    const name = routes[route.name] ? route.name : home;
    const Screen = routes[name];
    return (
        <>
            {/* key: a new route (or query) mounts a fresh screen with fresh state */}
            <Screen key={name + "?" + route.query} params={new URLSearchParams(route.query)} />
            {toastText && (
                <div class="toast" role="status">
                    {toastText}
                </div>
            )}
            {dialog && <Sheet d={dialog} />}
        </>
    );
}
