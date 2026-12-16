/*
 * Shown while the board restarts: counts down, then reloads the page. If the
 * board changed address (new Wi-Fi, hostname, port), the page will not come
 * back here: says where to look.
 */
import { useEffect, useState } from "preact/hooks";
import { espFirmware, RESTART_SECONDS } from "../core/espfw";
import { Icon } from "../core/icons";

export function RestartScreen() {
    const [left, setLeft] = useState(RESTART_SECONDS);
    useEffect(() => {
        if (left <= 0) return espFirmware.reload();
        const timer = setTimeout(() => setLeft(left - 1), 1000);
        return () => clearTimeout(timer);
    }, [left]);
    return (
        <div class="screen">
            <div class="fill card" style="align-items:center;justify-content:center;gap:10px;text-align:center" role="status" aria-label="Restarting">
                <span class="spin" style="color:var(--blue)">
                    <Icon name="refresh" size={32} />
                </span>
                <span style="font-size:18px;font-weight:600">Restarting the board</span>
                <span class="cap">This page reloads in {left} s</span>
                <span class="cap" style="max-width:300px;line-height:1.45">
                    If the Wi-Fi, hostname or HTTP port changed, open the board at its new address (http://&lt;hostname&gt;.local in station mode).
                </span>
            </div>
            <button class="btn btn-secondary" onClick={() => espFirmware.reload()}>
                <Icon name="refresh" size={20} />
                Reload now
            </button>
        </div>
    );
}
