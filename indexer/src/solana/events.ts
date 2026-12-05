import { BN, BorshCoder, EventParser } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import type { Calder } from "@calder/bindings";

type EventValue = null | boolean | number | string | EventValue[] | { [key: string]: EventValue };

export interface DecodedEvent {
  name: string;
  eventIndex: number;
  data: EventValue;
}

function eventValue(value: unknown): EventValue {
  if (value == null || typeof value === "number" || typeof value === "boolean" || typeof value === "string") return value ?? null;
  if (BN.isBN(value) || typeof value === "bigint") return value.toString();
  if (value instanceof PublicKey) return value.toBase58();
  if (Buffer.isBuffer(value)) return value.toString("base64");
  if (Array.isArray(value)) return value.map(eventValue);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, eventValue(item)]));
  throw new Error("Unsupported Calder event value");
}

export function calderEvents(idl: Calder) {
  const parser = new EventParser(new PublicKey(idl.address), new BorshCoder(idl));
  return (logs: string[]): DecodedEvent[] => {
    if (logs.includes("Log truncated")) throw new Error("Cannot index a transaction with truncated logs");
    return [...parser.parseLogs(logs)].map(({ name, data }, eventIndex) => ({ name, eventIndex, data: eventValue(data) }));
  };
}
