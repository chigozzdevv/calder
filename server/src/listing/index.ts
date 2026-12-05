import { network, port, reviewedMarkets } from "../common/config.ts";
import { serveJson } from "../common/http.ts";
import { calderProgram } from "../common/rpc.ts";
import { calderSigner, loadKeypair } from "../common/signer.ts";
import { Polymarket } from "../relayer/venues/polymarket.ts";
import { listingRoutes } from "./routes.ts";

const [program, signer, reviews] = await Promise.all([calderProgram(), loadKeypair("CALDER_LISTING_KEYPAIR"), reviewedMarkets()]);
serveJson(port("CALDER_LISTING_PORT", 8787), listingRoutes(new Polymarket(), reviews, calderSigner(program, network(), signer)));
