import { concat } from "viem";
import { useQueryClient } from "@tanstack/react-query";
import { ADMIN, INIT_CODE, PIXBASE, PROXY, SALT } from "../generated";
import { client, useTx } from "../lib";
import { IS_TEST, NET } from "../wagmi";

/** One-time launch: deploys PixBase through the deterministic CREATE2 proxy,
 *  so the contract always lands at the same address and the admin is fixed. */
export function Launch({ deployed }: { deployed: boolean }) {
  const { send, busy } = useTx();
  const qc = useQueryClient();
  const launch = async () => {
    const rc = await send("launch", PROXY, concat([SALT, INIT_CODE]), "🚀 PixBase is live!", 6_500_000n);
    if (rc) {
      for (let i = 0; i < 10; i++) {
        if (((await client.getCode({ address: PIXBASE })) ?? "0x") !== "0x") break;
        await new Promise((r) => setTimeout(r, 1500));
      }
      await qc.invalidateQueries();
      location.hash = "/";
    }
  };
  return (
    <div className="center narrow">
      <h1>{deployed ? "PixBase is live ✅" : "Launch PixBase 🚀"}</h1>
      <p className="muted">
        A one-time deployment of the PixBase contract on <b>{NET.name}</b>. It always lands at the same address and the admin (fee recipient) is fixed to:
      </p>
      <p className="mono small">{ADMIN}</p>
      <p className="mono small muted">Contract: {PIXBASE}</p>
      {deployed ? (
        <a href="#/"><button className="big">Open PixBase</button></a>
      ) : (
        <>
          <button className="big" disabled={!!busy} onClick={launch}>{busy ? "Launching…" : "Connect wallet and launch"}</button>
          <p className="muted small">Any wallet with a little ETH on {NET.name} can do this (usually a few cents). {IS_TEST ? <a href="?">Switch to Base mainnet</a> : <a href="?net=84532#/launch">Try on Base Sepolia first</a>}</p>
        </>
      )}
    </div>
  );
}
