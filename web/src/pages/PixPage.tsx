import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConnection } from "wagmi";
import { isAddress, parseEther, type Address } from "viem";
import { ago, CA, eth, getEthUsd, imageUrl, kb, read, same, short, toast, usd, useTx, ZERO, type Pix } from "../lib";
import { NET } from "../wagmi";

type Comment = { author: Address; time: number; text: string };

export function PixPage({ id }: { id: bigint }) {
  const { address } = useConnection();
  const pix = useQuery({ queryKey: ["pix", id.toString()], queryFn: () => read<Pix>("getPix", [id]) });
  const img = useQuery({ queryKey: ["img", id.toString()], queryFn: () => imageUrl(id), enabled: !!pix.data && !pix.data.hidden && pix.data.owner !== ZERO, staleTime: Infinity });
  const liked = useQuery({ queryKey: ["liked", id.toString(), address], queryFn: () => read<boolean>("liked", [id, address]), enabled: !!address });
  const comments = useQuery({ queryKey: ["comments", id.toString()], queryFn: () => read<Comment[]>("getComments", [id, 0n, 50n]) });
  const price = useQuery({ queryKey: ["ethusd"], queryFn: getEthUsd, staleTime: 300_000 }).data ?? 0;
  const { write, busy } = useTx();
  const [comment, setComment] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [tipAmt, setTipAmt] = useState("0.0003");
  const [to, setTo] = useState("");
  const [panel, setPanel] = useState<"" | "sell" | "send" | "tip">("");

  if (pix.isLoading) return <div className="center muted">Loading…</div>;
  const p = pix.data;
  if (!p || p.owner === ZERO) return <div className="center"><h2>NFT #{id.toString()} doesn't exist</h2><p className="muted">It was never minted or it was burned.</p><a href="#/">← Back</a></div>;
  const mine = same(p.owner, address);
  const url = location.href.split("#")[0] + "#/pix/" + id;

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: p.title, text: `"${p.title}" – a photo stored 100% on Base`, url });
      else { await navigator.clipboard.writeText(url); toast("Link copied", "ok"); }
    } catch { /* closed */ }
  };

  return (
    <div className="detail">
      <div className="bigimg">
        {p.hidden ? <div className="ph">Hidden by moderator</div> : img.data ? <img src={img.data} alt={p.title} /> : <div className="ph shimmer" />}
      </div>
      <div className="side">
        <div className="muted small">PixBase #{id.toString()}</div>
        <h1 style={{ margin: "4px 0 8px" }}>{p.title}</h1>
        {p.description && <p className="desc">{p.description}</p>}
        <div className="kv"><span>Creator</span><a href={"#/u/" + p.creator}>{short(p.creator)}</a></div>
        <div className="kv"><span>Owner</span><a href={"#/u/" + p.owner}>{mine ? "You" : short(p.owner)}</a></div>
        <div className="kv"><span>Minted</span><b>{ago(p.created)}</b></div>
        <div className="kv"><span>Stored on-chain</span><b>{kb(p.size)} · {["JPEG", "WebP", "PNG", "GIF"][p.mime]}</b></div>
        <div className="kv"><span>Creator royalty</span><b>{Number(p.royaltyBps) / 100}%</b></div>

        {p.price > 0n && (
          <div className="buybox">
            <div className="muted small">For sale</div>
            <div className="bigprice">{eth(p.price)} ETH <span className="muted">{usd(p.price, price)}</span></div>
            {!mine && <button className="big full" disabled={!!busy} onClick={() => write("buy", "buy", [id], "🎉 It's yours!", p.price)}>{busy === "buy" ? "Buying…" : "Buy now"}</button>}
          </div>
        )}

        <div className="row gap wrapr">
          <button className={"ghost" + (liked.data ? " liked" : "")} disabled={!!busy} onClick={() => write("like", "like", [id], liked.data ? "Like removed" : "♥ Liked")}>
            {liked.data ? "♥" : "♡"} {p.likes}
          </button>
          {!mine && <button className="ghost" onClick={() => setPanel(panel === "tip" ? "" : "tip")}>💸 Tip creator</button>}
          {mine && <button className="ghost" onClick={() => setPanel(panel === "sell" ? "" : "sell")}>{p.price > 0n ? "Change price" : "Sell"}</button>}
          {mine && <button className="ghost" onClick={() => setPanel(panel === "send" ? "" : "send")}>Send</button>}
          <button className="ghost" onClick={share}>Share</button>
          {img.data && <a href={img.data} download={`pixbase-${id}.${["jpg", "webp", "png", "gif"][p.mime]}`}><button className="ghost">Download</button></a>}
        </div>

        {panel === "tip" && (
          <div className="panel">
            <label>Tip amount (ETH)</label>
            <div className="row gap">
              <input value={tipAmt} onChange={(e) => setTipAmt(e.target.value)} inputMode="decimal" />
              <button disabled={!!busy} onClick={() => { try { const v = parseEther(tipAmt); write("tip", "tip", [id], "Tip sent – thank you!", v); } catch { toast("Enter an amount", "err"); } }}>Send tip</button>
            </div>
            <div className="muted small">{usd(safeEther(tipAmt), price)} · goes to the creator, 2.5% platform fee</div>
          </div>
        )}
        {panel === "sell" && (
          <div className="panel">
            <label>Price (ETH)</label>
            <div className="row gap">
              <input value={listPrice} placeholder={p.price > 0n ? eth(p.price) : "0.001"} onChange={(e) => setListPrice(e.target.value)} inputMode="decimal" />
              <button disabled={!!busy} onClick={() => { try { const v = parseEther(listPrice); if (v <= 0n) throw 0; write("list", "list", [id, v], "Listed for sale"); } catch { toast("Enter a price", "err"); } }}>List</button>
            </div>
            <div className="muted small">{usd(safeEther(listPrice), price)} · you receive the price minus 2.5% platform fee{!same(p.creator, address) && Number(p.royaltyBps) ? ` and ${Number(p.royaltyBps) / 100}% creator royalty` : ""}. No approval needed.</div>
            {p.price > 0n && <button className="ghost" disabled={!!busy} onClick={() => write("unlist", "unlist", [id], "Removed from sale")}>Stop selling</button>}
          </div>
        )}
        {panel === "send" && (
          <div className="panel">
            <label>Send this NFT to (0x… address)</label>
            <div className="row gap">
              <input value={to} placeholder="0x…" onChange={(e) => setTo(e.target.value.trim())} />
              <button disabled={!!busy || !isAddress(to)} onClick={() => write("send", "transferFrom", [address, to, id], "NFT sent")}>Send</button>
            </div>
            <button className="ghost danger" disabled={!!busy} onClick={() => confirm("Burn this NFT forever? This cannot be undone.") && write("burn", "burn", [id], "NFT burned")}>Burn NFT</button>
          </div>
        )}

        <div className="links small">
          <a href={`https://opensea.io/assets/base/${CA}/${id}`} target="_blank" rel="noreferrer">OpenSea ↗</a>
          <a href={`${NET.blockExplorers.default.url}/nft/${CA}/${id}`} target="_blank" rel="noreferrer">BaseScan ↗</a>
        </div>

        <h3>Comments <span className="muted">{p.comments.toString()}</span></h3>
        <div className="row gap">
          <input value={comment} maxLength={280} placeholder="Say something nice (saved on-chain)" onChange={(e) => setComment(e.target.value)} />
          <button disabled={!!busy || !comment.trim()} onClick={async () => { if (await write("comment", "comment", [id, comment.trim()], "Comment posted")) setComment(""); }}>Post</button>
        </div>
        <div className="comments">
          {(comments.data ?? []).map((c, i) => (
            <div key={i} className="comment">
              <a href={"#/u/" + c.author}>{short(c.author)}</a> <span className="muted small">{ago(Number(c.time))}</span>
              <div>{c.text}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function safeEther(v: string) {
  try { return parseEther(v || "0"); } catch { return 0n; }
}
