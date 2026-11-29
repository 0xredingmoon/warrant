# Posting the film

Everything a listing needs, in the order you will paste it. The film is
`renders/warrant-master.mp4` (2:45); the 60-second cut and the cover are in the same folder.

---

## YouTube

### Title (2 options)

```
Warrant: give an AI agent a spending mandate, not a wallet key
```

```
An AI agent with a wallet key can spend everything. Watch the contract say no.
```

The first is clearer to someone who does not know the space; the second opens on the problem,
which is what the film itself does. Both are under 100 characters.

### Description

```
An AI agent with a wallet key can spend everything in it. It only has to be asked nicely —
one hidden line on a web page is enough to make it try.

Warrant gives the agent a spending mandate instead. Which merchants, how much per payment,
per rolling day and in total, until when, and from what amount a human has to approve. The
agent signs a payment request; the WarrantVault contract checks every rule inside the payment
transaction. The agent never holds funds and never holds gas.

Everything in this film happened on QDay Aevum testnet, chain 44005. The two refusals are real
transactions, signed by real agent keys and rejected by the vault with a reason code you can
read in the explorer. Nothing is mocked, and no number is drawn or retyped.

Try it with no wallet, no install and no gas:
https://0xredingmoon.github.io/warrant/#try-the-attack

0:00 The key
0:30 The attack
1:15 The mandate
1:50 The record
2:26 Mandates, not keys

The vault, the factory and the registry are source-verified on the explorer. The contracts are
MIT licensed and this is testnet only — they have not been audited.

Built for the Aevum Builder Challenge #1 on QDay.

Source: https://github.com/0xredingmoon/warrant
Film source: https://github.com/0xredingmoon/warrant/tree/main/video-project

QDay: https://x.com/QDayOfficial
```

### Tags

```
AI agents, agent payments, crypto, stablecoin, spending limits, smart contracts,
account abstraction, ERC-4337, prompt injection, AI agent security, on-chain policy,
QDay, Aevum testnet, hackathon
```

Commas only, no hashtags — YouTube treats `#` in the tag field literally and `#` in the
description starts a tag chip, which is what you want there instead.

### Hashtags (the first three show above the title)

```
#AIAgents #Crypto #QDay
```

Put those on their own line at the very end of the description if you want the chips.

### Settings

| | |
|---|---|
| Visibility | Public |
| Category | Science & Technology |
| Language | English |
| Audience | Not made for kids |
| Thumbnail | `renders/cover/warrant-cover-1920x1080.png` |
| Playlist | optional, "Warrant" |

Upload the **master**. YouTube's own recommendation is the 60-second cut as a Short only if you
also reframe it vertical; do not upload the 16:9 short as a Short, it will be letterboxed.

---

## The X post

Two versions. The first carries the link in the post; the second is for a reply thread where the
link goes in the first reply, which some accounts prefer for reach.

### Single post (under 280)

```
An AI agent with a wallet key can spend everything in it.

We gave ours a mandate instead: merchants, caps, expiry — enforced by the contract, not the model.

Both attacks below are real on-chain refusals on Aevum testnet. 2 minutes:

@QDayOfficial
https://youtu.be/VIDEO_ID
```

Count before posting: X counts the URL as 23 characters regardless of length, and a mention
counts as its handle length.

### Post plus reply

```
Our agent had a wallet key, which meant it could spend everything in it. One hidden line on a
web page was enough for it to try.

So we stopped giving agents keys.
```

then, as the first reply:

```
Warrant gives an agent a spending mandate: which merchants, how much per payment, per rolling
day and in total, until when. The contract checks it inside the payment transaction, so the
model never gets a vote.

2:45, every refusal a real transaction on Aevum testnet:
https://youtu.be/VIDEO_ID

@QDayOfficial
```

### A thread, if you want one

1. The problem — an agent with a key can drain it, and a prompt injection is enough to make it try.
2. The refusal — the payment is signed and reaches the chain, and the contract rejects it; that rejection is itself a transaction with a reason code.
3. The mandate — per-payment, per rolling day, per lifetime, allowlist, expiry, approval threshold.
4. Two agent kinds, one policy — a plain key and an ERC-4337 Kernel account, both checked the same way.
5. The link and the video.

Keep the video link in post 1 of the thread, not at the end; most people never see the rest.

---

## Before you post

- Replace `VIDEO_ID` with the YouTube id once it is uploaded. The X post is written so the link is
  the last thing before the mention, which is where a link gets clicked.
- The video's refusal counter says 40; the live page says more by now. That is correct and already
  explained in `README-RENDER.md` — do not "fix" the video, and do not claim a specific current
  number in the post.
- Tag `@QDayOfficial` in the post body, as asked, and add the QDay handle to the YouTube
  description too (it is already there).
- The repo has no release with a squashed history problem: the film's source is on `main` under
  `video-project/`, so anyone can rebuild what they just watched.
