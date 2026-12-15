import { render } from "preact";
import "./style.css";
import { App } from "./core/app";
import { link } from "./core/link";
import { printer } from "./core/printer";
import { HOME, routes, watchJobEnd } from "./routes";

watchJobEnd(printer);
printer.attachLink();
link.start();

// On power-up with a saved job -> Recovery (DESIGN.md §7).
if (!location.hash && printer.recovery) location.hash = "#/recovery";

render(<App routes={routes} home={HOME} />, document.getElementById("app")!);
