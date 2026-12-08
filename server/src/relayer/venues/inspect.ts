import { fingerprint, Polymarket } from "./polymarket.ts";

const id = process.argv[2];
if (!id) throw new Error("Usage: inspect:polymarket <market-id>");
const venue = new Polymarket();
const market = await venue.market(id, { forResult: true });
const book = market.open ? await venue.orderBook(market) : null;
const yesFraction = await venue.finalResult(market);
console.log(JSON.stringify({ ...market, fingerprint: fingerprint(market), book, yesFraction }, (_, value) => (
  typeof value === "bigint" ? value.toString() : value
), 2));
