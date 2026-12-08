import { network } from "../common/config.ts";
import { calderProgram } from "../common/rpc.ts";
import { calderSigner, loadKeypair } from "../common/signer.ts";
import { runWorker } from "../common/worker.ts";
import { Polymarket } from "../relayer/venues/polymarket.ts";
import { markEvents } from "./jobs/marks.ts";
import { settleEvents } from "./jobs/settlement.ts";
import { completeWithdrawals } from "./jobs/withdrawals.ts";

const submit = process.argv.includes("--submit");
const program = await calderProgram(submit ? await loadKeypair("CALDER_KEEPER_KEYPAIR") : undefined);
const cluster = network();
const sign = submit ? calderSigner(program, cluster, await loadKeypair("CALDER_RELAYER_KEYPAIR")) : null;
const venue = new Polymarket();
await runWorker(async () => {
  await settleEvents(program, cluster, submit);
  await completeWithdrawals(program, submit);
  await markEvents(program, venue, sign);
});
