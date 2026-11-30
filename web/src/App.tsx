import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConnect, useConnection, useConnectors, useDisconnect } from "wagmi";
import { client, CA, go, short, useRoute, useToasts, read } from "./lib";
import { IS_TEST, NET } from "./wagmi";
import { Explore, Market } from "./pages/Gallery";
import { PixPage } from "./pages/PixPage";
import { Create } from "./pages/Create";
import { Profile } from "./pages/Profile";
import { Admin } from "./pages/Admin";
import { Launch } from "./pages/Launch";
import { About } from "./pages/About";

export default function App() {
  const route = useRoute();
  const { address } = useConnection();
  const deployed = useQuery({ queryKey: ["code"], queryFn: async () => ((await client.getCode({ address: CA })) ?? "0x") !== "0x", staleTime: 60_000 });
  const owner = useQuery({ queryKey: ["owner"], queryFn: () => read<string>("owner"), enabled: deployed.data === true });
  const isAdmin = !!address && !!owner.data && owner.data.toLowerCase() === address.toLowerCase();

  const parts = route.split("/").filter(Boolean);
  let page;
  if (deployed.isLoading) page = <div className="center muted">Loading…</div>;
  else if (deployed.data === false || parts[0] === "launch") page = <Launch deployed={!!deployed.data} />;
  else if (parts[0] === "pix" && parts[1]) page = <PixPage id={BigInt(parts[1])} />;
  else if (parts[0] === "create") page = <Create />;
  else if (parts[0] === "market") page = <Market />;
  else if (parts[0] === "u" && parts[1]) page = <Profile addr={parts[1]} />;
  else if (parts[0] === "me") page = address ? <Profile addr={address} /> : <ConnectFirst />;
  else if (parts[0] === "admin") page = <Admin isAdmin={isAdmin} />;
  else if (parts[0] === "about") page = <About />;
  else page = <Explore />;

  const tab = (p: string, label: string) => (
    <a href={"#/" + p} className={(parts[0] ?? "") === p ? "on" : ""}>{label}</a>
  );

  return (
    <>
      <header className="top">
        <a className="logo" href="#/"><img src="./favicon.svg" alt="" /> PixBase</a>
        {IS_TEST && <span className="pill warn">{NET.name}</span>}
        <nav className="tabs">
          {tab("", "Explore")}
          {tab("market", "Market")}
          {tab("create", "+ Create")}
          {tab("me", "My NFTs")}
          {isAdmin && tab("admin", "Admin")}
        </nav>
        <span className="sp" />
        <Wallet />
      </header>
      <main className="wrap">{page}</main>
      <footer className="foot">
        <span>Photos stored 100% on-chain on <b>Base</b> · no IPFS · no server</span>
        <span>
          <a href="#/about">How it works</a> · <a href={`${NET.blockExplorers.default.url}/address/${CA}`} target="_blank" rel="noreferrer">Contract</a> ·{" "}
          <a href="https://github.com/0xdonaldjtrump/pixbase" target="_blank" rel="noreferrer">GitHub</a>
        </span>
      </footer>
      <Toasts />
    </>
  );
}

function ConnectFirst() {
  return (
    <div className="center">
      <h2>Connect your wallet</h2>
      <p className="muted">to see the NFTs you own and create.</p>
      <button onClick={() => document.getElementById("connectBtn")?.click()}>Connect</button>
    </div>
  );
}

function Wallet() {
  const { address, isConnected } = useConnection();
  const connectors = useConnectors();
  const { connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  if (isConnected && address)
    return (
      <div className="wallet">
        <button className="ghost" onClick={() => go("/u/" + address)}>{short(address)}</button>
        <button className="ghost icon" title="Disconnect" onClick={() => disconnect()}>⏏</button>
      </div>
    );
  const hasInjected = typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum;
  return (
    <>
      <button id="connectBtn" onClick={() => setOpen(true)} disabled={isPending}>{isPending ? "Connecting…" : "Connect"}</button>
      {open && (
        <div className="modal" onClick={() => setOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>Connect a wallet</h3>
            {connectors.map((c) => {
              const isBase = c.id === "baseAccount";
              if (!isBase && !hasInjected && c.id !== "mock") return null;
              return (
                <button key={c.uid} className="opt" onClick={() => { connect({ connector: c }); setOpen(false); }}>
                  <b>{isBase ? "Base Account" : c.name === "Injected" ? "Browser wallet" : c.name}</b>
                  <span className="muted">{isBase ? "Smart wallet with a passkey – no extension needed" : "MetaMask, Rabby, Base app, Coinbase Wallet…"}</span>
                </button>
              );
            })}
            {!hasInjected && <p className="muted small">On a phone? Open this page inside the MetaMask or Base app browser, or use Base Account.</p>}
          </div>
        </div>
      )}
    </>
  );
}

function Toasts() {
  const list = useToasts();
  return (
    <div className="toasts">
      {list.map((t) => (
        <div key={t.id} className={"toast " + t.kind}>
          {t.text} {t.link && <a href={t.link} target="_blank" rel="noreferrer">view ↗</a>}
        </div>
      ))}
    </div>
  );
}
