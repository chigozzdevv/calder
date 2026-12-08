import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const idlSource = join(packageRoot, "src", "generated", "calder.json");
const idlTarget = join(packageRoot, "dist", "generated", "calder.json");

await mkdir(dirname(idlTarget), { recursive: true });
await copyFile(idlSource, idlTarget);
