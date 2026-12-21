import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { trace } from "./core.ts";

export default (pi: ExtensionAPI) => trace(pi, "first");
