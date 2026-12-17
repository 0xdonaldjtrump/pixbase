import { useSyncExternalStore, useState, useCallback } from "react";
import { createPublicClient, fallback, http, formatEther, type Address, type Hash } from "viem";
import { useQueryClient } from "@tanstack/react-query";
import { useConnection, useSwitchChain, useWriteContract, useSendTransaction } from "wagmi";
import { ABI, PIXBASE } from "./generated";
import { NET, config, E2E_RPC } from "./wagmi";
import { hexToBlobUrl } from "./image";

export const CA = ((import.meta.env.VITE_E2E_PIXBASE as string | undefined) || PIXBASE) as Address;
export const client = createPublicClient({
  chain: NET,
  transport: E2E_RPC ? http(E2E_RPC) : fallback(NET.id === 8453 ? [http("https://mainnet.base.org"), http("https://base-rpc.publicnode.com"), http()] : [http("https://sepolia.base.org"), http()]),
  batch: { multicall: !E2E_RPC },
});
void config;

export type Pix = {
  id: bigint; owner: Address; creator: Address; created: number; mime: number; hidden: boolean;
  likes: number; size: number; royaltyBps: bigint; price: bigint; comments: bigint; title: string; description: string;
};
export const ZERO = "0x0000000000000000000000000000000000000000";

export const read = <T,>(functionName: string, args: unknown[] = []) =>
  client.readContract({ address: CA, abi: ABI, functionName: functionName as never, args: args as never }) as Promise<T>;

/* ---------- images (cached as blob URLs) ---------- */
const imgCache = new Map<string, Promise<string>>();
export function imageUrl(id: bigint): Promise<string> {
  const k = id.toString();
  let p = imgCache.get(k);
  if (!p) {
    p = read<[string, string]>("imageData", [id]).then(([data, mime]) => (data === "0x" ? "" : hexToBlobUrl(data, mime)));
    p.catch(() => imgCache.delete(k));
    imgCache.set(k, p);
  }
  return p;
}

/* ---------- ETH price (Chainlink ETH/USD on Base mainnet) ---------- */
let ethUsd: Promise<number> | null = null;
export function getEthUsd(): Promise<number> {
  if (!ethUsd) {
    const feedClient = createPublicClient({ chain: { ...NET, id: 8453 } as typeof NET, transport: http("https://mainnet.base.org") });
    ethUsd = feedClient
      .readContract({
        address: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
        abi: [{ type: "function", name: "latestRoundData", stateMutability: "view", inputs: [], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }] }] as const,
        functionName: "latestRoundData",
      })
      .then((r) => Number(r[1]) / 1e8)
      .catch(() => 0);
  }
  return ethUsd;
}

/* ---------- formatting ---------- */
export const short = (a?: string) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
export const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export function eth(wei: bigint, digits = 5) {
  const n = Number(formatEther(wei));
  if (n === 0) return "0";
  if (n < 10 ** -digits) return "<" + 10 ** -digits;
  return n.toLocaleString("en-US", { maximumFractionDigits: n >= 1 ? 4 : digits });
}
export const usd = (wei: bigint, price: number) => (price ? "$" + (Number(formatEther(wei)) * price).toFixed(Number(formatEther(wei)) * price < 1 ? 3 : 2) : "");
export const ago = (ts: number) => {
  const s = Date.now() / 1000 - ts;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  if (s < 86400 * 30) return Math.floor(s / 86400) + " d ago";
  return new Date(ts * 1000).toLocaleDateString();
};
export const kb = (n: number) => (n / 1000).toFixed(1) + " KB";

/* ---------- tiny hash router ---------- */
const sub = (cb: () => void) => { addEventListener("hashchange", cb); return () => removeEventListener("hashchange", cb); };
export const useRoute = () => useSyncExternalStore(sub, () => location.hash.replace(/^#/, "") || "/");
export const go = (path: string) => { location.hash = path; scrollTo({ top: 0 }); };

/* ---------- toasts ---------- */
type Toast = { id: number; text: string; kind: "" | "ok" | "err"; link?: string };
let toasts: Toast[] = [];
const listeners = new Set<() => void>();
export function toast(text: string, kind: Toast["kind"] = "", link?: string, ms = 5000) {
  const t = { id: Math.random(), text, kind, link };
  toasts = [...toasts, t];
  listeners.forEach((l) => l());
  setTimeout(() => { toasts = toasts.filter((x) => x !== t); listeners.forEach((l) => l()); }, kind === "err" ? 9000 : ms);
}
export const useToasts = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => toasts);

export function friendly(e: unknown): string {
  const any = e as { shortMessage?: string; message?: string; name?: string; cause?: { data?: { errorName?: string } } };
  const msg = String(any?.shortMessage || any?.message || e);
  if (/rejected|denied|cancel/i.test(msg)) return "Cancelled in your wallet.";
  if (/insufficient funds/i.test(msg)) return "Not enough ETH on Base for this transaction (fee + gas).";
  const named = msg.match(/reverted with the following reason:\s*\n?(.*)|Error: (\w+)\(/);
  const map: Record<string, string> = {
    Paused: "The app is paused by the admin.", FeeTooLow: "The amount sent is too low.", BadTitle: "Title must be 1–60 characters.",
    BadText: "Text is empty or too long.", BadImage: "This image format is not accepted.", TooBig: "The photo is too big – pick a smaller size.",
    NotTokenOwner: "Only the owner of this NFT can do that.", NotListed: "This NFT is not for sale anymore.", WrongPrice: "The price changed – refresh.",
    OwnToken: "You already own this NFT.", NothingToWithdraw: "Nothing to withdraw.",
  };
  for (const k of Object.keys(map)) if (msg.includes(k)) return map[k];
  return (named?.[1] || named?.[2] || msg).split("\n")[0].slice(0, 160);
}

/* ---------- transactions ---------- */
/** Base Builder Code (ERC-8021) bc_vn7p3dgi: appended to every transaction for attribution on base.dev */
const DATA_SUFFIX = "0x62635f766e3770336467690b0080218021802180218021802180218021" as const;
export function useTx() {
  const { isConnected, chainId } = useConnection();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const ensure = useCallback(async () => {
    if (!isConnected) { document.getElementById("connectBtn")?.click(); throw new Error("Connect a wallet first."); }
    if (chainId !== NET.id) await switchChainAsync({ chainId: NET.id });
  }, [isConnected, chainId, switchChainAsync]);

  const finish = useCallback(async (hash: Hash, okText: string) => {
    toast("Waiting for Base…", "", undefined, 4000);
    const rc = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (rc.status !== "success") throw new Error("Transaction reverted.");
    toast(okText, "ok", `${NET.blockExplorers.default.url}/tx/${hash}`);
    await qc.invalidateQueries();
    return rc;
  }, [qc]);

  const write = useCallback(
    async (key: string, functionName: string, args: unknown[], okText: string, value?: bigint, gas?: bigint) => {
      setBusy(key);
      try {
        await ensure();
        toast("Confirm in your wallet…");
        const hash = await writeContractAsync({ address: CA, abi: ABI, functionName: functionName as never, args: args as never, value, gas, chainId: NET.id, dataSuffix: DATA_SUFFIX } as never);
        return await finish(hash, okText);
      } catch (e) {
        toast(friendly(e), "err");
        return null;
      } finally {
        setBusy(null);
      }
    },
    [ensure, writeContractAsync, finish],
  );

  const send = useCallback(
    async (key: string, to: Address, data: `0x${string}`, okText: string, gas?: bigint) => {
      setBusy(key);
      try {
        await ensure();
        toast("Confirm in your wallet…");
        const hash = await sendTransactionAsync({ to, data, gas, chainId: NET.id, dataSuffix: DATA_SUFFIX } as never);
        return await finish(hash, okText);
      } catch (e) {
        toast(friendly(e), "err");
        return null;
      } finally {
        setBusy(null);
      }
    },
    [ensure, sendTransactionAsync, finish],
  );

  return { write, send, busy };
}
