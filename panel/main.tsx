// The Progress panel: upstream's index.client.tsx, hosted by the Orca adapter.
import { mountClient } from "@getpaseo/plugin/host";
import contribute from "../index.client.tsx";

mountClient(contribute, document.getElementById("root")!);
