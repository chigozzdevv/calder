export type DocMeta = {
  /** Path segments after /docs. Empty for the docs home. */
  slug: string[];
  title: string;
  /** Short label for the sidebar and prev/next links. */
  label?: string;
  description: string;
};

export type DocSection = { title: string; pages: DocMeta[] };

export const sections: DocSection[] = [
  {
    title: "Get started",
    pages: [
      {
        slug: [],
        title: "Overview",
        description: "Calder is a shared USDC vault on Solana that takes the other side of perp and prediction trades for the apps built on it.",
      },
      {
        slug: ["quickstart"],
        title: "Quickstart",
        description: "Install the SDK, create a client and register an app.",
      },
    ],
  },
  {
    title: "Build an app",
    pages: [
      {
        slug: ["apps", "register"],
        title: "Register an app",
        description: "Register a signer app with the SDK, or a program app from your own Solana program.",
      },
      {
        slug: ["apps", "backing"],
        title: "Back your app",
        description: "Deposit USDC behind your app so it can take more risk than its starting capacity.",
      },
      {
        slug: ["apps", "markets"],
        title: "List markets",
        description: "Create perp, binary and event markets for your app from approved feeds and venues.",
      },
      {
        slug: ["apps", "manage"],
        title: "Manage your app",
        description: "Change your app's name, fee or signer, pause it, and collect its fees.",
      },
    ],
  },
  {
    title: "Perps",
    pages: [
      {
        slug: ["perps", "open"],
        title: "Open a position",
        description: "Authorize a perp order on your server and bind it with a fresh Pyth price.",
      },
      {
        slug: ["perps", "manage"],
        title: "Close and manage",
        description: "Close, add or remove collateral, renew a position and change its settings.",
      },
      {
        slug: ["perps", "prices"],
        title: "Pyth prices",
        description: "Pick a fresh, fully verified Pyth price update for each perp transaction.",
      },
    ],
  },
  {
    title: "Predictions",
    pages: [
      {
        slug: ["predictions", "list"],
        title: "List an event market",
        description: "Review a Polymarket market, get a signed listing and create the event market.",
      },
      {
        slug: ["predictions", "buy"],
        title: "Buy a claim",
        description: "Authorize a claim order and bind it with a signed venue update from a relayer.",
      },
      {
        slug: ["predictions", "redeem"],
        title: "Sell and redeem",
        description: "Sell a claim before trading closes, or redeem it after the market settles.",
      },
    ],
  },
  {
    title: "Liquidity",
    pages: [
      {
        slug: ["liquidity", "vault"],
        title: "Vault deposits",
        description: "Deposit USDC into the shared vault and receive vault shares.",
      },
      {
        slug: ["liquidity", "withdrawals"],
        title: "Withdrawals",
        description: "Request, cancel and complete withdrawals from the vault or an app's backing.",
      },
    ],
  },
  {
    title: "On-chain",
    pages: [
      {
        slug: ["cpi"],
        title: "Rust CPI",
        description: "Call Calder from your own Solana program, signing with your app address.",
      },
    ],
  },
  {
    title: "Operate",
    pages: [
      {
        slug: ["operate", "services"],
        title: "Services",
        description: "The off-chain services an event or perp integration runs, and their shared settings.",
      },
      {
        slug: ["operate", "listing-relayer"],
        title: "Listing and relayer",
        description: "Sign event listings and venue updates for reviewed Polymarket markets.",
      },
      {
        slug: ["operate", "keeper"],
        title: "Resolver and keeper",
        description: "Post event results, settle markets, mark prices and pay queued withdrawals.",
      },
      {
        slug: ["operate", "pyth"],
        title: "Pyth publisher",
        description: "Keep a fresh Pyth price account on chain for an approved feed.",
      },
    ],
  },
  {
    title: "Reference",
    pages: [
      {
        slug: ["reference", "sdk"],
        title: "SDK",
        description: "Every export of @calder/sdk, its arguments and what it returns.",
      },
      {
        slug: ["reference", "instructions"],
        title: "Instructions",
        description: "Every instruction in the Calder program, who signs it and its arguments.",
      },
      {
        slug: ["reference", "errors"],
        title: "Errors",
        description: "Every Calder program error, its code and what it means.",
      },
      {
        slug: ["reference", "limits"],
        title: "Limits",
        description: "Feed tiers, caps, durations and other limits enforced by the program.",
      },
    ],
  },
];

export const pages: DocMeta[] = sections.flatMap((section) => section.pages);

export function docHref(page: DocMeta): string {
  return page.slug.length ? `/docs/${page.slug.join("/")}` : "/docs";
}

export function docKey(slug: string[] | undefined): string {
  return (slug ?? []).join("/");
}

export function findDoc(slug: string[] | undefined): DocMeta | undefined {
  const key = docKey(slug);
  return pages.find((page) => docKey(page.slug) === key);
}

export function neighbours(page: DocMeta): { previous?: DocMeta; next?: DocMeta } {
  const index = pages.indexOf(page);
  return { previous: index > 0 ? pages[index - 1] : undefined, next: pages[index + 1] };
}
