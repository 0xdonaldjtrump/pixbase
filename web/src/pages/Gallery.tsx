import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { eth, getEthUsd, imageUrl, read, short, usd, ZERO, type Pix } from "../lib";

const PAGE = 12n;

export function Thumb({ id, hidden, className = "thumb" }: { id: bigint; hidden?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string>("");
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (hidden) return;
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const io = new IntersectionObserver((e) => {
      if (e[0].isIntersecting) {
        io.disconnect();
        imageUrl(id).then((u) => alive && setSrc(u)).catch(() => alive && setErr(true));
      }
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => { alive = false; io.disconnect(); };
  }, [id, hidden]);
  return (
    <div ref={ref} className={className}>
      {hidden ? <div className="ph">Hidden by moderator</div> : src ? <img src={src} alt="" /> : <div className={"ph" + (err ? "" : " shimmer")}>{err ? "Couldn't load" : ""}</div>}
    </div>
  );
}

export function Card({ p, price }: { p: Pix; price: number }) {
  return (
    <a className="card" href={"#/pix/" + p.id}>
      <Thumb id={p.id} hidden={p.hidden} />
      <div className="meta">
        <div className="t">{p.title}</div>
        <div className="row muted small">
          <span>by {short(p.creator)}</span>
          <span>♥ {p.likes}</span>
        </div>
        {p.price > 0n && <div className="price">{eth(p.price)} ETH <span className="muted">{usd(p.price, price)}</span></div>}
      </div>
    </a>
  );
}

export function Grid({ items, empty }: { items: Pix[]; empty: string }) {
  const price = useQuery({ queryKey: ["ethusd"], queryFn: getEthUsd, staleTime: 300_000 }).data ?? 0;
  const list = items.filter((p) => p.owner !== ZERO);
  if (!list.length) return <div className="empty">{empty}</div>;
  return <div className="grid">{list.map((p) => <Card key={p.id.toString()} p={p} price={price} />)}</div>;
}

function Stats() {
  const info = useQuery({ queryKey: ["info"], queryFn: () => read<readonly [bigint, bigint, bigint, bigint, bigint, number, number, boolean]>("info") });
  const price = useQuery({ queryKey: ["ethusd"], queryFn: getEthUsd, staleTime: 300_000 }).data ?? 0;
  const d = info.data;
  return (
    <div className="stats">
      <div><b>{d ? d[1].toString() : "–"}</b><span>photos on-chain</span></div>
      <div><b>{d ? d[2].toString() : "–"}</b><span>for sale</span></div>
      <div><b>{d ? eth(d[3], 4) : "–"} ETH</b><span>volume {d ? usd(d[3], price) : ""}</span></div>
      <div><b>{d ? usd(d[4], price) || eth(d[4]) : "–"}</b><span>mint fee</span></div>
    </div>
  );
}

export function Explore() {
  const q = useInfiniteQuery({
    queryKey: ["latest"],
    initialPageParam: 0n,
    queryFn: ({ pageParam }) => read<Pix[]>("latest", [pageParam, PAGE]),
    getNextPageParam: (last, all) => (BigInt(last.length) < PAGE ? undefined : BigInt(all.length) * PAGE),
  });
  const items = q.data?.pages.flat() ?? [];
  return (
    <>
      <section className="hero">
        <h1>Your photos as NFTs.<br /><span className="grad">Stored 100% on Base.</span></h1>
        <p className="muted">Upload a photo, give it a title and mint it. The image itself is written into the Base blockchain – no IPFS, no server, nothing that can disappear.</p>
        <div className="row gap">
          <a href="#/create"><button className="big">+ Create an NFT</button></a>
          <a href="#/about"><button className="ghost big">How it works</button></a>
        </div>
      </section>
      <Stats />
      <h2>Latest photos</h2>
      {q.isLoading ? <div className="grid">{[...Array(6)].map((_, i) => <div key={i} className="card"><div className="thumb"><div className="ph shimmer" /></div></div>)}</div>
        : q.isError ? <div className="empty">Couldn't reach Base. <button className="ghost" onClick={() => q.refetch()}>Retry</button></div>
        : <Grid items={items} empty="No photos yet – be the first to mint one!" />}
      {q.hasNextPage && <div className="center"><button className="ghost" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>{q.isFetchingNextPage ? "Loading…" : "Load more"}</button></div>}
    </>
  );
}

export function Market() {
  const q = useInfiniteQuery({
    queryKey: ["listings"],
    initialPageParam: 0n,
    queryFn: ({ pageParam }) => read<Pix[]>("getListings", [pageParam, PAGE]),
    getNextPageParam: (last, all) => (BigInt(last.length) < PAGE ? undefined : BigInt(all.length) * PAGE),
  });
  const [sort, setSort] = useState<"new" | "low" | "high">("new");
  let items = q.data?.pages.flat() ?? [];
  if (sort === "low") items = [...items].sort((a, b) => (a.price < b.price ? -1 : 1));
  if (sort === "high") items = [...items].sort((a, b) => (a.price > b.price ? -1 : 1));
  return (
    <>
      <div className="row between">
        <h1>Market</h1>
        <select value={sort} onChange={(e) => setSort(e.target.value as never)} style={{ width: "auto" }}>
          <option value="new">Newest listings</option>
          <option value="low">Price: low → high</option>
          <option value="high">Price: high → low</option>
        </select>
      </div>
      <p className="muted">Buy photos straight from their owners. Creators earn a royalty on every resale, paid automatically by the contract.</p>
      {q.isLoading ? <div className="center muted">Loading…</div> : <Grid items={items} empty="Nothing for sale right now." />}
      {q.hasNextPage && <div className="center"><button className="ghost" onClick={() => q.fetchNextPage()}>Load more</button></div>}
    </>
  );
}
