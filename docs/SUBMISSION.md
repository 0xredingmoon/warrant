# Aevum Builder Challenge #1, submission text

Paste-ready text for each field on the DoraHacks entry. Written in plain declarative prose: no
em dashes, no "delve", no "seamless", nothing that reads as generated.

The "what changed since the first submission" section is the point of this revision. Update it,
then the rest of this file, before resubmitting.

---

## Project name

```
Warrant
```

## One-line description

```
Spending mandates for AI agents: the contract decides what an agent may pay, not the model.
```

## Category

DeFi / AI agent infrastructure, QDay Aevum testnet, chain 44005.

## Short description (about 500 characters)

```
An AI agent with a wallet key can spend everything in it, and one hidden line on a web page is
enough to make it try. Warrant gives the agent a spending mandate instead: which merchants, how
much per payment, per rolling day and in total, until when, and from what amount a human has to
approve. The agent signs a payment request and the WarrantVault contract checks every rule inside
the payment transaction. The agent never holds funds and never holds gas.
```

## Full description

```
The problem

Agents are being handed wallet keys so they can pay for things. A key has no limits, so one
compromised prompt, one malicious page, one injected instruction is enough to drain the account.
Every guard placed in the agent's own loop is a guard the agent can be talked out of, because it
lives in the same place the attacker is talking to.

What Warrant does

The owner deposits tUSD8 into a vault they control and gives the agent a mandate. A mandate names
which merchants may be paid, the most that may leave in one payment, in a rolling 24-hour window
and in total, when it expires, and the amount above which a human has to approve. The agent signs
an EIP-712 payment intent. A relayer submits it. The vault checks the signature, the allowlist,
the three limits and the expiry inside the payment transaction, and either pays the merchant or
records a refusal with a reason code.

A refusal is a real outcome, not an error. It is its own transaction, it costs gas, and it is
written to the chain where anyone can read it. That is the difference between a policy and a
suggestion.

The same mandate works whether the agent signs with an ordinary secp256k1 key or is an ERC-4337
Kernel v3.1 smart account whose spending policy is that same mandate. Two agents of different
kinds, one vault, one rule set, one log.

What you can check without taking our word for it

The dashboard is live at https://0xredingmoon.github.io/warrant/ and its Try the attack panel
needs no wallet, no install and no gas. Two buttons ask the demonstration agent to break its own
mandate: an overspend above the per-payment cap, and a payment to an address the owner never
allowed. Both are signed for real and refused by the vault on Aevum testnet. Every refusal links
to the explorer transaction that contains it.

The factory, the registry and the demo vaults are source-verified on the Blockscout explorer, so
the exact code that holds the funds is readable there, not only the address.

Tests: 162 Foundry tests, including fork tests against the real tUSD8 on Aevum.

MIT licensed. Testnet only, and the contracts have not been audited.

Links

Repository: https://github.com/0xredingmoon/warrant
Dashboard: https://0xredingmoon.github.io/warrant/
Try the attack: https://0xredingmoon.github.io/warrant/#try-the-attack
Film: https://github.com/0xredingmoon/warrant/releases/latest
```

## What changed since the first submission

```
The first version was a working prototype: the vault, the mandate rules and a demo that proved a
refusal could be written to the chain. It was correct and it was hard to look at, and the way it
explained itself was a list of features. We went back and rebuilt the parts a judge actually
meets.

The film. The first cut was seventeen screenshots joined by half-second dissolves with a linear
zoom on each. It read as a slideshow, because that is what it was, and it said nothing about why
any of this matters. The new one is a two-minute-forty-five film in six acts that argues the point
in order: an agent with a key can be drained, this one is asked nicely and refused, so it gets
limits instead of a key, and the refusal is a transaction anyone can read. Every shot is a real
capture of the live dashboard, camera moves are eased and alternate direction, and the captions
are animated inside the picture rather than burned on afterwards so they cannot drift out of sync.
Its source is in the repository under video-project, so it can be rebuilt rather than trusted. A
60-second cut and a cover are published with it.

The score. The first version used a quiet pad. The new one is synthesised for the film: an
unresolved A-minor bed, a sub that only speaks on structural downbeats, an out-of-tune bell motif
that recurs, and a tick that enters with the attack. It never resolves to a major chord, because
the film ends on a refusal. Nothing is licensed, so there is nothing to clear.

The site. The dashboard was a wall of panels. It now reads as a document: the claim first, the
evidence under it, and the two refusal buttons close to the top so a judge with no wallet can
cause a real refusal within two clicks. Colour means state rather than decoration.

The demonstration. Both refusal buttons now go through the relayer with a demonstration key that
holds no tQDAY and can sign only those two fixed payments, so the panel cannot be abused into
paying anything else, by anyone.

And the things that were already there, which we did not touch: the same contracts at the same
verified addresses, 162 tests, and the Kernel smart-account agent.
```

## How it was built

```
Solidity with Foundry for the contracts, TypeScript for the SDK, relayer, merchant, MCP server and
demo, Next.js for the dashboard, and an HTML composition rendered frame by frame through headless
Chrome for the film. The film's renderer and its quality gate are in the repository; the gate
measures motion per second and fails a cut that is secretly a slideshow, which is the failure the
first version had.
```

## Before you submit

- Replace the video line under Links with the YouTube URL once the film is uploaded, and keep the
  releases link as well; the release is the file, YouTube is where people watch it.
- Check the refusal counter claim. The film says 40 as of its capture; the live page will be
  higher by the time a judge looks. Do not state a current number anywhere in the submission.
- Re-run `forge test` and confirm 162 before quoting the number.
- Re-read the "what changed" section out loud. It is the part that distinguishes a second attempt
  from a first one, and the only part a judge cannot get from the code.
