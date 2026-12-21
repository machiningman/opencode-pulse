import { build } from "esbuild";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import manifest from "./package.json" with { type: "json" };

const demo = process.argv.includes("--demo");
const out = demo ? "dist/demo" : "dist/app";
const licenses = `${out}/licenses`;
await rm(out, { recursive: true, force: true });
await mkdir(licenses, { recursive: true });
const base = {
  bundle: true,
  minify: true,
  legalComments: "eof",
  target: "es2023",
};
const node = { ...base, platform: "node", external: ["electron"] };
await Promise.all([
  build({
    ...node,
    entryPoints: ["src/main.ts"],
    format: "esm",
    outfile: `${out}/main.mjs`,
    banner: {
      js: `import {createRequire as req} from "node:module";const require=req(import.meta.url);`,
    },
    plugins: demo
      ? [
          {
            name: "fixture",
            setup(b) {
              b.onResolve({ filter: /\/monitor\.ts$/ }, () => ({
                path: process.cwd() + "/tests/demo.ts",
              }));
            },
          },
        ]
      : [],
  }),
  build({
    ...node,
    entryPoints: ["src/preload.ts"],
    outfile: `${out}/preload.cjs`,
  }),
  build({
    ...base,
    entryPoints: ["src/ui.tsx"],
    outfile: `${out}/ui.js`,
    loader: { ".woff2": "file", ".woff": "file" },
  }),
  ...["index.html", "icon.png"].map((file) =>
    copyFile("src/" + file, out + "/" + file),
  ),
  copyFile("LICENSE", `${licenses}/LICENSE`),
  // The @opencode/client tarball omits the license from anomalyco/opencode (tag v2.6.6).
  ...(!demo
    ? [
        copyFile(
          "third-party-licenses/opencode-LICENSE.txt",
          `${licenses}/opencode-LICENSE.txt`,
        ),
      ]
    : []),
  ...[
    "@fontsource-variable/manrope",
    "@fontsource/ibm-plex-mono",
    "react",
    "react-dom",
    "scheduler",
    "lucide-react",
  ].map((pkg) =>
    copyFile(
      "node_modules/" + pkg + "/LICENSE",
      `${licenses}/${pkg.split("/").pop()}-LICENSE.txt`,
    ),
  ),
  writeFile(
    out + "/package.json",
    JSON.stringify({
      name: demo ? "pulse-test" : manifest.name,
      productName: demo ? "Pulse Test" : manifest.productName,
      version: manifest.version,
      license: manifest.license,
      private: manifest.private,
      main: "main.mjs",
    }),
  ),
]);
