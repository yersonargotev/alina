#!/usr/bin/env bun
import { runCli } from "./cli";
import { CliError } from "./session";
import type { Keychain } from "./session";

const SERVICE = "alina";

const keychainError = (error: unknown) =>
  new CliError(
    `No se pudo usar el llavero del sistema: ${error instanceof Error ? error.message : String(error)}`
  );

/** The OS keychain (macOS Keychain, libsecret, Windows Credential Manager) */
const osKeychain: Keychain = {
  get: async (name) =>
    await Bun.secrets
      .get({ service: SERVICE, name })
      .catch((error: unknown) => {
        throw keychainError(error);
      }),
  set: async (name, value) =>
    await Bun.secrets
      .set({ service: SERVICE, name, value })
      .catch((error: unknown) => {
        throw keychainError(error);
      }),
  delete: async (name) =>
    await Bun.secrets
      .delete({ service: SERVICE, name })
      .catch((error: unknown) => {
        throw keychainError(error);
      }),
};

process.exitCode = await runCli(Bun.argv.slice(2), {
  env: process.env,
  fetch: async (url, init) => await fetch(url, init),
  keychain: osKeychain,
  readStdin: async () => await Bun.stdin.text(),
  write: (text) => process.stdout.write(text),
  writeError: (text) => process.stderr.write(text),
  sleep: async (ms) => await Bun.sleep(ms),
  now: () => Date.now(),
});
