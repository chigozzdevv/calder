import type { ComponentType } from "react";
import { BackApp, ListMarkets, ManageApp, RegisterApp } from "@/components/docs/pages/apps";
import { RustCpi } from "@/components/docs/pages/cpi";
import { Overview, Quickstart } from "@/components/docs/pages/get-started";
import { VaultDeposits, Withdrawals } from "@/components/docs/pages/liquidity";
import { ListingRelayer, PythPublisher, ResolverKeeper, Services } from "@/components/docs/pages/operate";
import { ManagePosition, OpenPosition, PythPrices } from "@/components/docs/pages/perps";
import { BuyClaim, ListEvent, SellRedeem } from "@/components/docs/pages/predictions";
import { ErrorsReference, InstructionsReference, LimitsReference, SdkReference } from "@/components/docs/pages/reference";

/** Page bodies, keyed by the slug joined with "/". Every page in source.ts needs an entry. */
export const docContent: Record<string, ComponentType> = {
  "": Overview,
  quickstart: Quickstart,
  "apps/register": RegisterApp,
  "apps/backing": BackApp,
  "apps/markets": ListMarkets,
  "apps/manage": ManageApp,
  "perps/open": OpenPosition,
  "perps/manage": ManagePosition,
  "perps/prices": PythPrices,
  "predictions/list": ListEvent,
  "predictions/buy": BuyClaim,
  "predictions/redeem": SellRedeem,
  "liquidity/vault": VaultDeposits,
  "liquidity/withdrawals": Withdrawals,
  cpi: RustCpi,
  "operate/services": Services,
  "operate/listing-relayer": ListingRelayer,
  "operate/keeper": ResolverKeeper,
  "operate/pyth": PythPublisher,
  "reference/sdk": SdkReference,
  "reference/instructions": InstructionsReference,
  "reference/errors": ErrorsReference,
  "reference/limits": LimitsReference,
};
