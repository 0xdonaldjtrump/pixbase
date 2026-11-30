import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatEther, parseEther } from "viem";
import { CA, client, eth, getEthUsd, read, toast, usd, useTx } from "../lib";

export function Admin({ isAdmin }: { isAdmin: boolean }) {
  const info = useQuery({ queryKey: ["info"], queryFn: () => read<readonly [bigint, bigint, bigint, bigint, bigint, number, number, boolean]>("info") });
  const balance = useQuery({ queryKey: ["cbal"], queryFn: () => client.getBalance({ address: CA }) });
  const pendingTotal = useQuery({ queryKey: ["tpend"], queryFn: () => read<bigint>("totalPendingWei") });
  const price = useQuery({ queryKey: ["ethusd"], queryFn: getEthUsd, staleTime: 300_000 }).data ?? 0;
  const { write, busy } = useTx();
  const [fee, setFee] = useState("");
  const [bps, setBps] = useState("");
  const [maxB, setMaxB] = useState("");
  const [paused, setPaused] = useState(false);
  const [hid, setHid] = useState("");

  useEffect(() => {
    const d = info.data;
    if (!d) return;
    setFee(formatEther(d[4])); setBps(String(d[5])); setMaxB(String(d[6])); setPaused(d[7]);
  }, [info.data]);

  if (!isAdmin) return <div className="center"><h2>Admin only</h2><p className="muted">Connect the admin wallet to manage PixBase.</p></div>;
  const d = info.data;
  const extra = balance.data !== undefined && pendingTotal.data !== undefined ? balance.data - pendingTotal.data : 0n;

  return (
    <div className="admin">
      <h1>Admin</h1>
      <p className="muted">Mint fees, 2.5% of every sale and 2.5% of every tip are sent to your wallet automatically in the same transaction – there is nothing to collect here.</p>
      <div className="stats">
        <div><b>{d ? d[0].toString() : "–"}</b><span>minted</span></div>
        <div><b>{d ? d[1].toString() : "–"}</b><span>existing</span></div>
        <div><b>{d ? eth(d[3], 4) : "–"} ETH</b><span>sales volume {d ? usd(d[3], price) : ""}</span></div>
        <div><b>{balance.data !== undefined ? eth(balance.data) : "–"} ETH</b><span>in contract (users' pending)</span></div>
      </div>

      <div className="panel">
        <h3>Settings</h3>
        <label>Mint fee (ETH) <span className="muted">{(() => { try { return usd(parseEther(fee || "0"), price); } catch { return ""; } })()}</span></label>
        <input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" />
        <label>Platform fee on sales &amp; tips (basis points, 250 = 2.5%, max 1000)</label>
        <input value={bps} onChange={(e) => setBps(e.target.value)} inputMode="numeric" />
        <label>Max photo size (bytes, max 98300)</label>
        <input value={maxB} onChange={(e) => setMaxB(e.target.value)} inputMode="numeric" />
        <label className="check"><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> Pause minting, comments and the market</label>
        <button disabled={!!busy} onClick={() => { try { write("set", "setSettings", [parseEther(fee), Number(bps), Number(maxB), paused], "Settings saved"); } catch { toast("Check the values", "err"); } }}>Save settings</button>
      </div>

      <div className="panel">
        <h3>Moderation</h3>
        <p className="muted small">Hiding a photo removes the image from the app and from the NFT metadata (marketplaces show a placeholder). The bytes stay on-chain – nothing can be deleted from a blockchain.</p>
        <div className="row gap">
          <input value={hid} placeholder="NFT number, e.g. 12" onChange={(e) => setHid(e.target.value.replace(/\D/g, ""))} />
          <button disabled={!hid || !!busy} onClick={() => write("hide", "setHidden", [BigInt(hid), true], "Hidden")}>Hide</button>
          <button className="ghost" disabled={!hid || !!busy} onClick={() => write("show", "setHidden", [BigInt(hid), false], "Visible again")}>Unhide</button>
        </div>
      </div>

      {extra > 0n && (
        <div className="panel row between">
          <span>{eth(extra)} ETH was sent to the contract directly (not owed to anyone).</span>
          <button disabled={!!busy} onClick={() => write("sweep", "sweep", [], "Sent to your wallet")}>Withdraw it</button>
        </div>
      )}
    </div>
  );
}
