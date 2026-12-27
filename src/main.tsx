import "@fontsource-variable/geist";
import { render } from "preact";
import "./styles/base.css";
import "./styles/panels.css";
import "./styles/hands.css";
import { App } from "./ui/App";

render(<App />, document.getElementById("app")!);
