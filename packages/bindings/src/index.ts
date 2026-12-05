import { readFile } from "node:fs/promises";
import { Program } from "@coral-xyz/anchor";
import type { Provider } from "@coral-xyz/anchor";
import type { Calder } from "../../../contracts/target/types/calder.ts";

export type { Calder };

export async function loadCalderIdl(): Promise<Calder> {
  const path = process.env.CALDER_IDL_PATH || new URL("../../../contracts/target/idl/calder.json", import.meta.url);
  const idl = JSON.parse(await readFile(path, "utf8")) as Calder;
  if (idl.metadata?.name !== "calder") throw new Error("Expected a generated Calder IDL");
  return idl;
}

export async function loadCalderProgram(provider: Provider): Promise<Program<Calder>> {
  return new Program<Calder>(await loadCalderIdl(), provider);
}
