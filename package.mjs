import { packager } from "@electron/packager";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, join } from "node:path";

const electronVersion = createRequire(import.meta.url)(
  "electron/package.json",
).version;

const out = "release";
await mkdir(out, { recursive: true });
const stage = await mkdtemp(join(out, ".package-"));
let keepStage = false;
try {
  const [packaged] = await packager({
    dir: "dist/app",
    out: stage,
    tmpdir: stage,
    icon: "src/icon.ico",
    electronVersion,
    platform: "win32",
    arch: "x64",
    asar: true,
    prune: false,
    extraResource: ["dist/app/licenses"],
  });

  // Preserve the previous folder until packaging has succeeded.
  const destination = join(out, basename(packaged));
  const previous = join(stage, "previous");
  const hadPrevious = await rename(destination, previous).then(
    () => true,
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    },
  );
  try {
    await rename(packaged, destination);
  } catch (error) {
    if (hadPrevious) {
      try {
        await rename(previous, destination);
      } catch (restoreError) {
        keepStage = true;
        throw new AggregateError(
          [error, restoreError],
          `Previous build retained at ${previous}`,
        );
      }
    }
    throw error;
  }
  console.log(destination);
} finally {
  if (!keepStage) await rm(stage, { recursive: true, force: true });
}
