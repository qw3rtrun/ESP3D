/* Status: everything [ESP420] says, as a list. */
import { useEffect } from "preact/hooks";
import { backOf, ScreenProps } from "../core/app";
import { board } from "../core/board";
import { Icon } from "../core/icons";
import { Empty, Header } from "../core/ui";

export function StatusScreen({ params }: ScreenProps) {
    useEffect(() => void board.loadStatus(), []);
    const items = board.status;
    return (
        <div class="screen">
            <Header title="Status" back={backOf(params, "main")}>
                <button class="icon-btn" aria-label="Refresh" onClick={() => board.loadStatus()}>
                    <Icon name="refresh" size={20} />
                </button>
            </Header>
            {items ? (
                <div class="fill scroll-y list" aria-label="Status">
                    {items.map((it, i) => (
                        <div key={i} class="list-row" style="justify-content:space-between;min-height:44px">
                            <span>{it.id}</span>
                            <span class="mono" style="font-size:13px;color:var(--text-2);text-align:right;overflow-wrap:anywhere">
                                {it.value}
                            </span>
                        </div>
                    ))}
                </div>
            ) : (
                <Empty title={board.error ? "Cannot read the status" : "Loading…"}>{board.error === "login" ? "Log in first" : board.error}</Empty>
            )}
        </div>
    );
}
