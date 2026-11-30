import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConnection } from "wagmi";
import { encodeFunctionData, isAddress, parseEventLogs, type Address } from "viem";
import { estimateTotalFee } from "viem/op-stack";
import { ABI } from "../generated";
import { CA, client, eth, getEthUsd, go, kb, read, toast, usd, useTx, ZERO } from "../lib";
import { encode, loadImage, NO_ADJUST, render, SIZES, toChunks, type Adjust, type Crop, type Encoded } from "../image";

export function Create() {
  const { address } = useConnection();
  const [src, setSrc] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState<Crop>("square");
  const [zoom, setZoom] = useState(1);
  const [adj, setAdj] = useState<Adjust>(NO_ADJUST);
  const [size, setSize] = useState<(typeof SIZES)[number]["key"]>("m");
  const [enc, setEnc] = useState<Encoded | null>(null);
  const [working, setWorking] = useState(false);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [royalty, setRoyalty] = useState(5);
  const [gift, setGift] = useState("");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { write, busy } = useTx();

  const fee = useQuery({ queryKey: ["mintFee"], queryFn: () => read<bigint>("mintFee") });
  const maxBytes = useQuery({ queryKey: ["maxBytes"], queryFn: () => read<number>("maxBytes") });
  const price = useQuery({ queryKey: ["ethusd"], queryFn: getEthUsd, staleTime: 300_000 }).data ?? 0;

  // re-encode (debounced) whenever the photo or the settings change
  useEffect(() => {
    if (!src) return;
    let alive = true;
    setWorking(true);
    const t = setTimeout(async () => {
      try {
        const s = SIZES.find((x) => x.key === size)!;
        const limit = Math.min(s.bytes, (maxBytes.data ?? 48_000) - 200);
        const e = await encode(render(src, crop, adj, s.side, zoom), limit);
        if (alive) setEnc((old) => { if (old) URL.revokeObjectURL(old.url); return e; });
      } catch (err) {
        toast(String((err as Error).message), "err");
      } finally {
        if (alive) setWorking(false);
      }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [src, crop, adj, size, zoom, maxBytes.data]);

  const giftOk = !gift || isAddress(gift);
  const args = enc ? [gift && isAddress(gift) ? gift : ZERO, title.trim(), desc.trim(), enc.mime, BigInt(royalty * 100), toChunks(enc.bytes)] : null;

  const cost = useQuery({
    queryKey: ["mintCost", enc?.bytes.length, address],
    enabled: !!enc && !!address && fee.data !== undefined,
    queryFn: async () => {
      const data = encodeFunctionData({ abi: ABI, functionName: "mint", args: [ZERO, "x", "", enc!.mime, 0n, toChunks(enc!.bytes)] as never });
      try {
        return await estimateTotalFee(client as never, { account: address as Address, to: CA, data, value: fee.data, chain: client.chain } as never);
      } catch {
        const gas = BigInt(enc!.bytes.length) * 240n + 400_000n;
        return gas * (await client.getGasPrice());
      }
    },
  });

  const pick = async (f?: File | null) => {
    if (!f) return;
    try {
      const bmp = await loadImage(f);
      setSrc(bmp); setZoom(1); setAdj(NO_ADJUST);
      if (!title) setTitle(f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").slice(0, 60));
    } catch (e) { toast((e as Error).message, "err"); }
  };

  const mint = async () => {
    if (!args || fee.data === undefined) return;
    if (!title.trim()) return toast("Give your photo a title", "err");
    if (!giftOk) return toast("The gift address is not valid", "err");
    const gas = BigInt(enc!.bytes.length) * 260n + 600_000n;
    const rc = await write("mint", "mint", args, "🎉 Minted! Your photo now lives on Base.", fee.data, gas);
    if (rc) {
      const ev = parseEventLogs({ abi: ABI, logs: rc.logs, eventName: "Minted" })[0] as { args: { id: bigint } } | undefined;
      go(ev ? "/pix/" + ev.args.id : "/");
    }
  };

  const slider = (k: keyof Omit<Adjust, "bw">, label: string, min = -50, max = 50) => (
    <label className="slider">
      <span>{label}<b>{adj[k] > 0 ? "+" : ""}{adj[k]}</b></span>
      <input type="range" min={min} max={max} value={adj[k]} onChange={(e) => setAdj({ ...adj, [k]: Number(e.target.value) })} />
    </label>
  );

  return (
    <div className="create">
      <h1>Create an NFT</h1>
      {!src ? (
        <div
          className={"drop" + (drag ? " over" : "")}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
        >
          <div className="big-ico">📷</div>
          <b>Choose a photo or drop it here</b>
          <span className="muted">JPG, PNG, WebP or a phone photo · it will be optimised to fit on-chain</span>
        </div>
      ) : (
        <div className="editor">
          <div className="preview">
            {enc ? <img src={enc.url} alt="preview" /> : <div className="ph shimmer" />}
            {working && <div className="badge">optimising…</div>}
            {enc && <div className="badge right">{enc.width}×{enc.height} · {kb(enc.bytes.length)}</div>}
          </div>
          <div className="controls">
            <div className="seg">
              {(["square", "portrait", "original"] as Crop[]).map((c) => (
                <button key={c} className={crop === c ? "on" : ""} onClick={() => setCrop(c)}>{c === "square" ? "1:1" : c === "portrait" ? "4:5" : "Original"}</button>
              ))}
            </div>
            <label className="slider"><span>Zoom<b>{zoom.toFixed(1)}×</b></span><input type="range" min={1} max={3} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
            {slider("brightness", "Brightness")}
            {slider("contrast", "Contrast")}
            {slider("saturation", "Saturation", -100, 100)}
            {slider("warmth", "Warmth")}
            <div className="row gap">
              <button className={"ghost" + (adj.bw ? " on" : "")} onClick={() => setAdj({ ...adj, bw: !adj.bw })}>B&amp;W</button>
              <button className="ghost" onClick={() => { setAdj(NO_ADJUST); setZoom(1); }}>Reset</button>
              <button className="ghost" onClick={() => fileRef.current?.click()}>Other photo</button>
            </div>
            <div className="seg sizes">
              {SIZES.map((s) => (
                <button key={s.key} className={size === s.key ? "on" : ""} onClick={() => setSize(s.key)}>
                  <b>{s.label}</b><span>≤{Math.round(s.bytes / 1000)} KB</span>
                </button>
              ))}
            </div>
            <p className="muted small">Bigger = sharper, but more gas. Location data (EXIF/GPS) is removed automatically.</p>
          </div>
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />

      {src && (
        <div className="form">
          <label>Title</label>
          <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sunset over the Wieprz" />
          <label>Description <span className="muted">(optional)</span></label>
          <textarea value={desc} maxLength={500} rows={3} onChange={(e) => setDesc(e.target.value)} placeholder="Where, when, what's the story?" />
          <label className="slider"><span>Your royalty on resales<b>{royalty}%</b></span><input type="range" min={0} max={10} value={royalty} onChange={(e) => setRoyalty(Number(e.target.value))} /></label>
          <details>
            <summary>Mint as a gift for someone else</summary>
            <input value={gift} placeholder="0x… (leave empty to keep it yourself)" onChange={(e) => setGift(e.target.value.trim())} className={giftOk ? "" : "bad"} />
          </details>
          <div className="costbox">
            <div className="kv"><span>Mint fee</span><b>{fee.data !== undefined ? `${eth(fee.data)} ETH ${usd(fee.data, price)}` : "…"}</b></div>
            <div className="kv"><span>Network gas (estimate)</span><b>{!address ? "connect wallet" : cost.data ? `${eth(cost.data)} ETH ${usd(cost.data, price)}` : "…"}</b></div>
          </div>
          <button className="big full" disabled={!enc || working || !!busy || !title.trim()} onClick={mint}>
            {busy === "mint" ? "Minting…" : working ? "Optimising…" : "Mint on Base"}
          </button>
          <p className="muted small center">The photo is written into the blockchain and cannot be deleted later. Only upload photos you have the right to share.</p>
        </div>
      )}
    </div>
  );
}
