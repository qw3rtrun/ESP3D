import { render } from "preact";
import "./style.css";
import { App } from "./core/app";
import { printer } from "./core/printer";
import { HOME, routes, watchJobEnd } from "./routes";

watchJobEnd(printer);
// Starts in offline mode: the printer connects from Home's switch.
printer.attachLink();

render(<App routes={routes} home={HOME} />, document.getElementById("app")!);
