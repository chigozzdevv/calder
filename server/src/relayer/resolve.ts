import { reviewedMarkets } from "../common/config.ts";
import { calderProgram } from "../common/rpc.ts";
import { loadKeypair } from "../common/signer.ts";
import { runWorker } from "../common/worker.ts";
import { postResults } from "./results.ts";
import { Polymarket } from "./venues/polymarket.ts";

const signer = process.argv.includes("--submit") ? await loadKeypair("CALDER_RESOLVER_KEYPAIR") : undefined;
const [program, reviews] = await Promise.all([calderProgram(signer), reviewedMarkets()]);
const venue = new Polymarket();
await runWorker(() => postResults(program, venue, reviews, signer?.publicKey));
