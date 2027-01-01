import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
const npm = process.env.npm_execpath;

if (!npm) {
  throw new Error("Run with npm run test:package");
}

const packageJson = { private: true, type: "module" };

const tsconfig = {
  compilerOptions: {
    target: "ES2022",
    module: "NodeNext",
    moduleResolution: "NodeNext",
    strict: true,
    noEmit: true,
    skipLibCheck: false,
  },
  files: ["consumer.ts"],
};

const runtimeConsumer = `import assert from "node:assert/strict";
import { connectNfs3 } from "enefes";

const resolved = import.meta.resolve("enefes");
const installed = new URL("./node_modules/enefes/", import.meta.url).href;
assert.ok(resolved.startsWith(installed), resolved);
assert.equal(typeof connectNfs3, "function");
console.log("Node resolved enefes to", resolved);
`;

const typeConsumer = `import { connectNfs3, type ConnectNfs3Options } from "enefes";

const options: ConnectNfs3Options = {
  host: "localhost",
  path: "/export",
  connect: () => { throw new Error("unused"); },
};

export const open = () => connectNfs3(options);
`;

function runNode(args, cwd) {
  execFileSync(process.execPath, args, { cwd, stdio: "inherit" });
}

// Inside the checkout, "enefes" could resolve to the repository itself.
const temp = mkdtempSync(join(tmpdir(), "enefes-package-"));

try {
  runNode([npm, "pack", "--ignore-scripts", "--pack-destination", temp], root);

  const tarballs = readdirSync(temp).filter((name) => name.endsWith(".tgz"));
  if (tarballs.length !== 1) {
    throw new Error(`Expected one tarball, found ${tarballs.length}`);
  }

  const consumer = join(temp, "consumer");
  mkdirSync(consumer);
  writeFileSync(join(consumer, "package.json"), JSON.stringify(packageJson));
  writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify(tsconfig));
  writeFileSync(join(consumer, "consumer.mjs"), runtimeConsumer);
  writeFileSync(join(consumer, "consumer.ts"), typeConsumer);

  runNode(
    [npm, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", join(temp, tarballs[0])],
    consumer,
  );
  runNode(["consumer.mjs"], consumer);
  runNode([tsc, "-p", "tsconfig.json"], consumer);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
