import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConnection } from "wagmi";
import { isAddress, type Address } from "viem";
import { eth, getEthUsd, read, same, short, toast, usd, useTx, type Pix } from "../lib";
import { Grid } from "./Gallery";
import { NET } from "../wagmi";

export function Profile({ addr }: { addr: string }) {
  const { address } = useConnection();
  const [tab, setTab] = useState<"owned" | "created">("owned");
  const { write, busy } = useTx();
  const valid = isAddress(addr);
  const a = addr as Address;
  const stats = useQuery({ queryKey: ["stats", addr], queryFn: () => read<readonly [number, number, number, number, bigint]>("stats", [a]), enabled: valid });
  const pending = useQuery({ queryKey: ["pending", addr], queryFn: () => read<bigint>("pendingWithdrawals", [a]), enabled: valid });
  const price = useQuery({ queryKey: ["ethusd"], queryFn: getEthUsd, staleTime: 300_000 }).data ?? 0;
  const list = useQuery({
    queryKey: ["plist", addr, tab],
    enabled: valid,
    queryFn: async () => {
      const ids = await read<bigint[]>(tab === "owned" ? "tokensOf" : "createdBy", [a]);
      const sorted = [...ids].sort((x, y) => (x > y ? -1 : 1)).slice(0, 60);
      return sorted.length ? read<Pix[]>("getPixBatch", [sorted]) : [];
    },
  });
  if (!valid) return <div className="center">Not a valid address.</div>;
  const me = same(address, addr);
  const s = stats.data;

  return (
    <>
      <div className="profile">
        <div className="ava" style={{ background: `linear-gradient(135deg, #${addr.slice(2, 8)}, #${addr.slice(-6)})` }} />
        <div>
          <h1 style={{ margin: 0 }}>{me ? "My NFTs" : short(addr)}</h1>
          <div className="muted small mono">
            {addr} ·{" "}
            <a href="#" onClick={(e) => { e.preventDefault(); navigator.clipboard.writeText(location.href.split("#")[0] + "#/u/" + addr); toast("Profile link copied", "ok"); }}>share</a> ·{" "}
            <a href={`${NET.blockExplorers.default.url}/address/${addr}`} target="_blank" rel="noreferrer">BaseScan ↗</a>
          </div>
        </div>
      </div>
      <div className="stats">
        <div><b>{s ? s[0] : "–"}</b><span>created</span></div>
        <div><b>{s ? s[3] : "–"}</b><span>likes received</span></div>
        <div><b>{s ? s[1] : "–"}</b><span>sold</span></div>
        <div><b>{s ? eth(s[4], 4) : "–"} ETH</b><span>earned {s ? usd(s[4], price) : ""}</span></div>
      </div>
      {me && pending.data !== undefined && pending.data > 0n && (
        <div className="panel row between">
          <span>You have <b>{eth(pending.data)} ETH</b> waiting in the contract.</span>
          <button disabled={!!busy} onClick={() => write("wd", "withdraw", [], "Sent to your wallet")}>Withdraw</button>
        </div>
      )}
      <div className="seg" style={{ maxWidth: 320, margin: "18px 0" }}>
        <button className={tab === "owned" ? "on" : ""} onClick={() => setTab("owned")}>Owned</button>
        <button className={tab === "created" ? "on" : ""} onClick={() => setTab("created")}>Created</button>
      </div>
      {list.isLoading ? <div className="center muted">Loading…</div> : <Grid items={list.data ?? []} empty={me ? "Nothing here yet – go create your first photo NFT!" : "Nothing here yet."} />}
    </>
  );
}
