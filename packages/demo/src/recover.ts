/**
 * Moves the remaining tUSD8 out of the demonstration vault back to the demo account, so the same funds can fund a fresh
 * run instead of being stranded in a vault nobody will use again.
 *
 * Run from packages/demo with:  npx tsx src/recover.ts
 * Set RECOVER_VAULT to a different vault if you are not recovering the live attack page's vault.
 */
import { createPublicClient, createWalletClient, http, formatUnits, parseAbi, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const rpcUrl = process.env.RPC_URL ?? "https://rpc-test.qday.info";
const TOKEN = "0x456569838f1d43009A91ebA4263147Afd7233483" as Address;
const VAULT = (process.env.RECOVER_VAULT ?? "0xC3Cd5BEF962C78e5f673386f808046E9812e905e") as Address;

const key = readFileSync(resolve(here, "../../../.demo/demo-deployer.key"), "utf8").trim();
const account = privateKeyToAccount((key.startsWith("0x") ? key : `0x${key}`) as `0x${string}`);

const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const vaultAbi = parseAbi([
  "function owner() view returns (address)",
  "function withdraw(address to, uint256 amount)",
]);

const aevum = { id: 44005, name: "QDay Aevum", nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } } as const;

const publicClient = createPublicClient({ chain: aevum, transport: http(rpcUrl) });
const walletClient = createWalletClient({ account, chain: aevum, transport: http(rpcUrl) });

const owner = await publicClient.readContract({ address: VAULT, abi: vaultAbi, functionName: "owner" });
if (owner.toLowerCase() !== account.address.toLowerCase()) {
  console.error(`This key (${account.address}) does not own ${VAULT} (owner ${owner}). Nothing withdrawn.`);
  process.exit(1);
}

const balance = await publicClient.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [VAULT] });
if (balance === 0n) {
  console.log(`Vault ${VAULT} is already empty. Nothing to do.`);
  process.exit(0);
}

console.log(`Vault ${VAULT} holds ${formatUnits(balance, 6)} tUSD8; withdrawing to ${account.address}…`);
const hash = await walletClient.writeContract({
  address: VAULT,
  abi: vaultAbi,
  functionName: "withdraw",
  args: [account.address, balance],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
console.log(`withdrawn in ${hash} (block ${receipt.blockNumber}, ${receipt.status})`);
const after = await publicClient.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [account.address] });
console.log(`account now holds ${formatUnits(after, 6)} tUSD8`);
