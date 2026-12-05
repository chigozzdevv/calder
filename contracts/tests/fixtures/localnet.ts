import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";

export interface GenesisAccount {
  address: PublicKey;
  owner: PublicKey;
  data: Buffer;
  lamports?: number;
}

async function availablePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  if (!address || typeof address === "string") throw new Error("Could not allocate a local TCP port");
  return address.port;
}

async function stopValidator(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const closed = once(child, "close");
  child.kill("SIGTERM");
  const forceStop = setTimeout(() => child.kill("SIGKILL"), 5_000);
  try {
    await closed;
  } finally {
    clearTimeout(forceStop);
  }
}

export async function startValidator(
  t: TestContext,
  programId: PublicKey,
  payer: PublicKey,
  accounts: GenesisAccount[],
) {
  const binary = fileURLToPath(new URL("../../target/deploy/calder.so", import.meta.url));
  await access(binary);
  const directory = await mkdtemp(join(tmpdir(), "calder-localnet-"));
  const fixtures = join(directory, "accounts");
  const ledger = join(directory, "ledger");
  const logPath = join(directory, "output.log");
  let validator: ChildProcess | undefined;
  let ready = false;
  let stopping: Promise<void> | undefined;
  const stop = () => stopping ??= (async () => {
    // Let web3.js close its idle signature WebSocket before stopping the validator.
    if (ready) await delay(1_000);
    if (validator) await stopValidator(validator);
    await rm(directory, { recursive: true, force: true });
  })();
  t.after(stop);

  await mkdir(fixtures);
  await Promise.all(accounts.map(({ address, owner, data, lamports = 10_000_000 }) => writeFile(join(fixtures, `${address}.json`), JSON.stringify({
    pubkey: address.toBase58(),
    account: {
      lamports,
      data: [data.toString("base64"), "base64"],
      owner: owner.toBase58(),
      executable: false,
      rentEpoch: 0,
    },
  }))));

  const rpcPort = await availablePort();
  let faucetPort = await availablePort();
  while (faucetPort === rpcPort || faucetPort === rpcPort + 1) faucetPort = await availablePort();
  const connection = new Connection(`http://127.0.0.1:${rpcPort}`, "confirmed");
  const log = await open(logPath, "w");
  try {
    validator = spawn("solana-test-validator", [
      "--bind-address", "127.0.0.1",
      "--ledger", ledger,
      "--rpc-port", String(rpcPort),
      "--faucet-port", String(faucetPort),
      "--account-dir", fixtures,
      "--mint", payer.toBase58(),
      "--upgradeable-program", programId.toBase58(), binary, payer.toBase58(),
      "--quiet",
    ], { stdio: ["ignore", log.fd, log.fd] });
  } finally {
    await log.close();
  }

  const deadline = Date.now() + 30_000;
  let startupError: Error | undefined;
  validator.on("error", (error) => { startupError = error; });
  while (Date.now() < deadline && !startupError && validator.exitCode === null && validator.signalCode === null) {
    const [slot, balance, program] = await Promise.all([
      connection.getSlot().catch(() => 0),
      connection.getBalance(payer).catch(() => 0),
      connection.getAccountInfo(programId).catch(() => null),
    ]);
    if (slot >= 4 && balance > 0 && program?.executable) {
      ready = true;
      return { connection, stop };
    }
    await delay(200);
  }
  const output = (await readFile(logPath, "utf8")).trim();
  const ledgerLog = await readFile(join(ledger, "validator.log"), "utf8").catch(() => "");
  const details = startupError?.message || output || ledgerLog.trim().split("\n").slice(-15).join("\n");
  throw new Error(`Local validator did not start (exit ${validator.exitCode}, signal ${validator.signalCode})\n${details}`, { cause: startupError });
}

export async function validatorTime(connection: Connection): Promise<bigint> {
  const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  if (!clock) throw new Error("Local validator did not return the Clock sysvar");
  return clock.data.readBigInt64LE(32);
}
