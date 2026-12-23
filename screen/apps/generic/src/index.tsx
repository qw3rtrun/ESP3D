import { render } from "preact";
import "./style.css";
import { App } from "./core/app";
import { HOME, routes } from "./routes";

render(<App routes={routes} home={HOME} />, document.getElementById("app")!);
