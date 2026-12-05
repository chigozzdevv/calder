import { network } from "../common/config.ts";
import { calderProgram } from "../common/rpc.ts";
import { loadKeypair } from "../common/signer.ts";
import { runWorker } from "../common/worker.ts";
import { settleEvents } from "./jobs/settlement.ts";

const submit = process.argv.includes("--submit");
const program = await calderProgram(submit ? await loadKeypair("CALDER_KEEPER_KEYPAIR") : undefined);
const cluster = network();
await runWorker(() => settleEvents(program, cluster, submit));
