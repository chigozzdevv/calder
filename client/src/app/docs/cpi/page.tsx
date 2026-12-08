import { DocsCode, DocsNotice, DocsPage, DocsSection, DocsInlineCode } from "@/components/docs/docs-components";

export default function CpiPage() {
  return (
    <DocsPage
      title="Rust CPI integration"
      description="Use Calder from an on-chain Solana app program. The app program authorizes trades by signing as its Calder app PDA, so this path does not use an off-chain order signer."
    >
      <DocsNotice>
        The Calder program source enables Anchor CPI generation with its <DocsInlineCode>cpi</DocsInlineCode> feature. In this checkout, the Cargo package is <DocsInlineCode>calder</DocsInlineCode>; there is no separate <DocsInlineCode>calder-cpi</DocsInlineCode> package or consumer demo program to copy. Treat the account lists below as the source of truth and generate the CPI client from the same revision and IDL you deploy.
      </DocsNotice>

      <DocsSection id="dependency" title="1. Depend on the Calder program crate">
        <p>For an app program built in the same workspace, depend on the Calder program source with the <DocsInlineCode>cpi</DocsInlineCode> feature. This feature disables Calder’s entrypoint while exposing generated CPI helpers.</p>
        <DocsCode>{`[dependencies]
calder = { path = "../calder", features = ["cpi"] }`}</DocsCode>
        <p>This is a local source dependency, not a published crate. Match Anchor versions and use the same generated program interface as the deployed Calder program.</p>
      </DocsSection>

      <DocsSection id="register" title="2. Register the app PDA">
        <p>Calder derives the signer address as <DocsInlineCode>find_program_address([b"calder-app"], app_program_id)</DocsInlineCode>. Your app program must sign for that PDA with <DocsInlineCode>invoke_signed</DocsInlineCode> when it calls Calder’s <DocsInlineCode>register_app</DocsInlineCode> instruction. Registration records <DocsInlineCode>AppAuthorization::Program(app_program_id)</DocsInlineCode> and creates the app, backing, backing mint, locked backing, and program registration accounts.</p>
        <p>Generated CPI account struct: <DocsInlineCode>calder::cpi::accounts::RegisterApp</DocsInlineCode>. Required accounts, taken from Calder’s source: <DocsInlineCode>app_address</DocsInlineCode>, <DocsInlineCode>app_program</DocsInlineCode>, <DocsInlineCode>authority</DocsInlineCode>, <DocsInlineCode>protocol</DocsInlineCode>, <DocsInlineCode>app</DocsInlineCode>, <DocsInlineCode>backing</DocsInlineCode>, <DocsInlineCode>backing_mint</DocsInlineCode>, <DocsInlineCode>locked_backing</DocsInlineCode>, <DocsInlineCode>registration</DocsInlineCode>, <DocsInlineCode>token_program</DocsInlineCode>, and <DocsInlineCode>system_program</DocsInlineCode>.</p>
        <DocsCode>{`// Structural outline only: derive every Calder PDA from the deployed
// Calder program ID and pass the exact accounts listed in the generated IDL.
let app_address = Pubkey::find_program_address(
    &[b"calder-app"],
    app_program_id,
).0;

// Call calder::cpi::register_app with
// CpiContext::new_with_signer(..., &[app_program_seeds])`}</DocsCode>
        <p>The outline is intentionally not a paste-ready instruction: the caller must derive and supply the deployment-specific Calder PDAs and payer accounts from the generated IDL. Do not replace those with guessed addresses.</p>
      </DocsSection>

      <DocsSection id="authorize" title="3. Authorize trades with the app PDA">
        <p>For program-authorized apps, Calder requires the correct app PDA as a signer in the bind instruction and does not require a signer approval object. Your app program validates its own user and order policy, then signs the CPI with the same <DocsInlineCode>calder-app</DocsInlineCode> PDA seeds.</p>
        <p><DocsInlineCode>BindPosition</DocsInlineCode> requires: <DocsInlineCode>owner</DocsInlineCode>, optional <DocsInlineCode>app_address</DocsInlineCode>, <DocsInlineCode>protocol</DocsInlineCode>, <DocsInlineCode>app</DocsInlineCode>, <DocsInlineCode>backing</DocsInlineCode>, <DocsInlineCode>market</DocsInlineCode>, <DocsInlineCode>feed</DocsInlineCode>, <DocsInlineCode>vault</DocsInlineCode>, <DocsInlineCode>shared_reserve</DocsInlineCode>, <DocsInlineCode>usdc_mint</DocsInlineCode>, <DocsInlineCode>position</DocsInlineCode>, <DocsInlineCode>escrow</DocsInlineCode>, <DocsInlineCode>fill</DocsInlineCode>, <DocsInlineCode>owner_usdc</DocsInlineCode>, <DocsInlineCode>vault_tokens</DocsInlineCode>, <DocsInlineCode>price_update</DocsInlineCode>, <DocsInlineCode>instructions</DocsInlineCode>, <DocsInlineCode>token_program</DocsInlineCode>, and <DocsInlineCode>system_program</DocsInlineCode>. The account constraints and order arguments are defined in <DocsInlineCode>contracts/programs/calder/src/instructions/perps/bind.rs</DocsInlineCode> and the generated IDL.</p>
      </DocsSection>

      <DocsSection id="events" title="Event-market CPI">
        <p><DocsInlineCode>bind_event_claim</DocsInlineCode> follows the same program-PDA authorization rule, but also needs a current signed venue update, a registered relayer account, and risk-group remaining accounts. Its exact account structure is <DocsInlineCode>BindEventClaim</DocsInlineCode> in <DocsInlineCode>contracts/programs/calder/src/instructions/claims/bind.rs</DocsInlineCode>. Use the generated IDL for the full account and remaining-account list; event listing and relayer signing still happen outside the app program.</p>
      </DocsSection>

      <DocsSection id="release" title="Keep the CPI interface in sync">
        <p>After changing the Calder instruction accounts or arguments, rebuild the Anchor IDL and regenerate/recompile the consumer. A caller compiled against a different interface can fail during CPI even when its business logic is unchanged.</p>
        <DocsCode>{`cd contracts
anchor build`}</DocsCode>
        <p>The current repository does not include a downstream CPI integration test or example app crate, so validate a consumer against the target cluster and deployed program before relying on it.</p>
      </DocsSection>
    </DocsPage>
  );
}
