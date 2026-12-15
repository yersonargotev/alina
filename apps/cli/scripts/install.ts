/**
 * Installs the compiled `alina` binary (`bun run build`) into a directory on
 * the PATH: ALINA_INSTALL_DIR, or ~/.local/bin by default.
 */
import { chmod, copyFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const binary = path.resolve(import.meta.dir, "../dist/alina");
if (!(await Bun.file(binary).exists())) {
  throw new Error(`${binary} does not exist: run \`bun run build\` first`);
}

const directory =
  process.env.ALINA_INSTALL_DIR ?? path.join(homedir(), ".local", "bin");
const target = path.join(directory, "alina");
await mkdir(directory, { recursive: true });
await copyFile(binary, target);
await chmod(target, 0o755);
process.stdout.write(`Installed ${target}\n`);

const onPath = (process.env.PATH ?? "")
  .split(path.delimiter)
  .some((entry) => path.resolve(entry) === path.resolve(directory));
if (!onPath) {
  process.stdout.write(
    `${directory} is not on your PATH. Add it, for example:\n  export PATH="${directory}:$PATH"\n`
  );
}
