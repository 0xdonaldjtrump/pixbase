import { createConfig, http, fallback } from "wagmi";
import { base, baseSepolia } from "wagmi/chains";
import { baseAccount, injected, mock } from "wagmi/connectors";

/** only for automated local tests (never set in the published build) */
export const E2E_RPC: string | undefined = import.meta.env.VITE_E2E_RPC;
/** ?net=84532 opens the app on Base Sepolia (test network). */
const picked = new URLSearchParams(location.search).get("net") === "84532" ? baseSepolia : base;
export const NET = (E2E_RPC ? { ...picked, rpcUrls: { default: { http: [E2E_RPC] } } } : picked) as typeof base;
export const IS_TEST = (NET.id as number) === baseSepolia.id;
const e2eAccount = new URLSearchParams(location.search).get("as") as `0x${string}` | null;

export const config = createConfig({
  chains: [NET],
  connectors: [
    ...(E2E_RPC && e2eAccount ? [mock({ accounts: [e2eAccount], features: { reconnect: true } })] : []),
    injected({ shimDisconnect: true }),
    baseAccount({ appName: "PixBase", appLogoUrl: new URL("./favicon.svg", location.href).href }),
  ],
  transports: {
    [base.id]: E2E_RPC ? http(E2E_RPC) : fallback([http("https://mainnet.base.org"), http("https://base-rpc.publicnode.com"), http()]),
    [baseSepolia.id]: fallback([http("https://sepolia.base.org"), http()]),
  } as never,
});

export const EXPLORER = NET.blockExplorers.default.url;

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
