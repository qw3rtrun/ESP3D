/*
 * App shell: hash router, app-wide toast and confirm sheet.
 *
 * Screens are Vue components that receive the route's query string as the
 * `params` prop. They read the reactive printer model directly, so they
 * re-render on their own when the fields they use change.
 */
import { Component, createApp, h, reactive, ref } from "vue";
import { Icon } from "./icons";

export interface ScreenProps {
    params: URLSearchParams;
}

/** "#/keypad?h=e0" for route "keypad" and params {h: "e0"}. */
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

// ------------------------------------------------------------ overlays

interface ConfirmOptions {
    title: string;
    body?: string;
    confirmLabel: string;
    danger?: boolean;
}

type Dialog = ConfirmOptions & { resolve: (ok: boolean) => void };

const ui = reactive({ toast: "", dialog: null as Dialog | null });
let toastTimer = 0;

export function toast(text: string) {
    ui.toast = text;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (ui.toast = ""), 2400);
}

export function confirm(options: ConfirmOptions): Promise<boolean> {
    ui.dialog?.resolve(false);
    return new Promise((resolve) => (ui.dialog = { ...options, resolve }));
}

function closeDialog(ok: boolean) {
    const d = ui.dialog;
    ui.dialog = null;
    d?.resolve(ok);
}

function Sheet({ d }: { d: ConfirmOptions }) {
    return (
        <div class="backdrop" onClick={(e: MouseEvent) => e.target === e.currentTarget && closeDialog(false)}>
            <div class="sheet" role="alertdialog" aria-modal="true" aria-label={d.title}>
                <span class="sheet-title">{d.title}</span>
                {d.body && <span class="sheet-body">{d.body}</span>}
                <div class="row-2">
                    <button class="btn btn-secondary" onClick={() => closeDialog(false)}>
                        Cancel
                    </button>
                    <button class={`btn ${d.danger ? "btn-red" : "btn-green"}`} onClick={() => closeDialog(true)}>
                        <Icon name={d.danger ? "trash" : "check"} size={18} />
                        {d.confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}

// --------------------------------------------------------------- shell

export function startApp(el: Element, routes: Record<string, Component>, home: string) {
    const route = ref(currentRoute());
    addEventListener("hashchange", () => {
        if (ui.dialog) closeDialog(false);
        route.value = currentRoute();
    });

    const Root = () => {
        const { name: wanted, query } = route.value;
        const name = routes[wanted] ? wanted : home;
        const Screen = routes[name];
        return (
            <>
                {/* key: a new route (or query) mounts a fresh screen with fresh state */}
                {h(Screen, { key: name + "?" + query, params: new URLSearchParams(query) })}
                {ui.toast && (
                    <div class="toast" role="status">
                        {ui.toast}
                    </div>
                )}
                {ui.dialog && <Sheet d={ui.dialog} />}
            </>
        );
    };
    createApp(Root).mount(el);
}
