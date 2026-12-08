import { A, C, Callout, Code, H2, P, Table } from "@/components/docs/ui";

export function RustCpi() {
  return (
    <>
      <P>
        A program app has no signer key. Instead, your program signs each call to Calder with its{" "}
        <strong className="font-medium text-[#e4e4f0]">app address</strong>: the PDA of the seed <C>&quot;calder-app&quot;</C> under
        your program ID. Only your program can sign for it, so nobody else can register your program or trade as your app.
      </P>

      <H2>Add the crate</H2>
      <P>
        Depend on the Calder program crate with its <C>cpi</C> feature, which turns off its entrypoint and exposes the generated CPI
        helpers. Calder builds with Anchor 0.31.3.
      </P>
      <Code title="Cargo.toml" lang="toml">{`
[dependencies]
calder = { path = "../calder", features = ["cpi"] }
`}</Code>

      <H2>Derive your app address</H2>
      <Code lang="rust">{`
let (app_address, bump) = Pubkey::find_program_address(&[b"calder-app"], &crate::ID);
let signer_seeds: &[&[&[u8]]] = &[&[b"calder-app", &[bump]]];
`}</Code>

      <H2>Register</H2>
      <P>
        Your program calls <C>register_app</C> and signs for the app address. The authority wallet signs the transaction too, as payer
        and as the app&apos;s authority.
      </P>
      <Code lang="rust">{`
use calder::cpi::{self, accounts::RegisterApp};

cpi::register_app(CpiContext::new_with_signer(
    ctx.accounts.calder_program.to_account_info(),
    RegisterApp {
        app_address: ctx.accounts.app_address.to_account_info(),
        app_program: ctx.accounts.this_program.to_account_info(),
        authority: ctx.accounts.authority.to_account_info(),
        protocol: ctx.accounts.protocol.to_account_info(),
        app: ctx.accounts.app.to_account_info(),
        backing: ctx.accounts.backing.to_account_info(),
        backing_mint: ctx.accounts.backing_mint.to_account_info(),
        locked_backing: ctx.accounts.locked_backing.to_account_info(),
        registration: ctx.accounts.registration.to_account_info(),
        token_program: ctx.accounts.token_program.to_account_info(),
        system_program: ctx.accounts.system_program.to_account_info(),
    },
    signer_seeds,
))?;
`}</Code>
      <Table
        head={["Account", "Address"]}
        rows={[
          [<C key="1">app_program</C>, "Your program ID"],
          [<C key="2">app</C>, <C key="2a">[&quot;app&quot;, protocol.apps as u64 LE]</C>],
          [<C key="3">backing</C>, <C key="3a">[&quot;backing&quot;, app]</C>],
          [<C key="4">backing_mint</C>, <C key="4a">[&quot;backing-mint&quot;, app]</C>],
          [<C key="5">locked_backing</C>, <C key="5a">[&quot;locked-backing&quot;, app]</C>],
          [<C key="6">registration</C>, <C key="6a">[&quot;program&quot;, your program ID]</C>],
        ]}
      />
      <P>
        All addresses are PDAs of the Calder program. A program ID can be registered once; a second registration fails with{" "}
        <C>ProgramAlreadyRegistered</C>.
      </P>
      <Callout>
        Only call <C>register_app</C> when your own admin asks for it, for example by checking that the signer is your program&apos;s
        upgrade authority. Otherwise anyone could register your program under their own wallet.
      </Callout>

      <H2>Trade</H2>
      <P>
        To bind a trade, pass your app address as <C>app_address</C> and sign the CPI with the same seeds. Pass <C>None</C> for{" "}
        <C>approval</C>: the app address signature is the authorization. Your program decides which trades to take.
      </P>
      <Table
        head={["Instruction", "Accounts struct"]}
        rows={[
          [<C key="1">bind_position(order, None)</C>, <C key="1a">BindPosition</C>],
          [<C key="2">bind_event_claim(order, update, None)</C>, <C key="2a">BindEventClaim</C>],
          [<C key="3">bind_binary_claim(order, None)</C>, <C key="3a">BindBinaryClaim</C>],
          [<C key="4">renew_position(None)</C>, <C key="4a">RenewPosition</C>],
          [<C key="5">update_position(settings, None)</C>, <C key="5a">UpdatePosition</C>],
          [<C key="6">close_position(size, limit_price, None)</C>, <C key="6a">ClosePosition, with your app address as closer</C>],
        ]}
      />
      <P>
        The trader still signs as <C>owner</C> and pays the collateral or cost. <C>bind_event_claim</C> still needs a relayer-signed
        venue update and its Ed25519 instruction in the transaction, and the market&apos;s risk groups as remaining accounts. See{" "}
        <A href="/docs/predictions/buy">Buy a claim</A>.
      </P>

      <H2>Keep the interface in sync</H2>
      <P>
        Build against the same Calder revision and IDL as the deployed program. A caller compiled against different accounts or
        arguments fails at CPI time.
      </P>
    </>
  );
}
