import { network, port, reviewedMarkets } from "../common/config.ts";
import { serveJson } from "../common/http.ts";
import { calderProgram } from "../common/rpc.ts";
import { calderSigner, loadKeypair } from "../common/signer.ts";
import { signedQuote } from "./prices.ts";
import { Polymarket } from "./venues/polymarket.ts";

const [program, signer, reviews] = await Promise.all([calderProgram(), loadKeypair("CALDER_RELAYER_KEYPAIR"), reviewedMarkets()]);
const sign = calderSigner(program, network(), signer);
const venue = new Polymarket();
serveJson(port("CALDER_RELAYER_PORT", 8788), async (url) => {
  const id = /^\/quotes\/([1-9][0-9]{0,31})$/.exec(url.pathname)?.[1];
  if (id) return signedQuote(id, venue, reviews, sign);
});
