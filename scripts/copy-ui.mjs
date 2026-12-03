import { cp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const source = path.join(root, "apps", "ui", "dist");
const target = path.join(root, "apps", "desktop", "ui-dist");

await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
console.log(`UI скопирован: ${source} -> ${target}`);
