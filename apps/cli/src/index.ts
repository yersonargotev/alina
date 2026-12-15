#!/usr/bin/env bun
import { runCli } from "./cli";
import { CliError } from "./session";
import type { Keychain } from "./session";

const SERVICE = "alina";

const keychainError = (error: unknown) =>
  new CliError(
    `No se pudo usar el llavero del sistema: ${error instanceof Error ? error.message : String(error)}`
  );

/** A keychain operation whose failure reads as a CLI error */
const fromKeychain = async <T>(operation: Promise<T>) =>
  await operation.catch((error: unknown) => {
    throw keychainError(error);
  });

/** The OS keychain (macOS Keychain, libsecret, Windows Credential Manager) */
const osKeychain: Keychain = {
  get: async (name) =>
    await fromKeychain(Bun.secrets.get({ service: SERVICE, name })),
  set: async (name, value) =>
    await fromKeychain(Bun.secrets.set({ service: SERVICE, name, value })),
  delete: async (name) =>
    await fromKeychain(Bun.secrets.delete({ service: SERVICE, name })),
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
