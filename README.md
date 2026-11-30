# 📷 PixBase — photo NFTs stored 100% on Base

**Live app:** https://0xdonaldjtrump.github.io/pixbase/

Upload a photo, give it a title, mint it. The **image bytes are written into the Base blockchain itself**. The NFT metadata, image included, is built by the smart contract on request. There is no IPFS and no server, so nothing can disappear.

## Features

| | |
|---|---|
| 🖼️ **Fully on-chain images** | Photos are stored in SSTORE2 data contracts (up to 4 × 24 KB per photo). `tokenURI` returns base64 JSON with a `data:image/...` URI |
| ✂️ **In-browser editor** | Crop (1:1, 4:5, original), zoom, brightness, contrast, saturation, warmth and B&W. Automatic WebP/JPEG compression to fit the size you pick. EXIF/GPS data is stripped |
| 🛒 **Built-in marketplace** | List / buy / unlist with no approval transaction. **EIP-2981 royalties** (0–10%, set by the creator) are paid on every resale |
| ❤️ **Social, on-chain** | Likes, comments (280 chars) and tips to creators |
| 🎁 **Gift mint** | Mint a photo directly into someone else's wallet |
| 👤 **Profiles** | Owned / created photos, likes received, sales and earnings |
| 🛡️ **Moderation** | The admin can hide an image from the app and the metadata (EIP-4906 refresh) |
| 🔐 **Safe payments** | Pull-payment fallback (`pendingWithdrawals`) and ReentrancyGuard. The image format is checked by magic bytes |
| 👛 **Wallets** | Any injected wallet (MetaMask, Rabby, Base app, Coinbase Wallet) + **Base Account** smart wallet |
| 📇 **Standards** | ERC-721 Enumerable, EIP-2981, EIP-4906, ERC-7572 `contractURI` |

## Stack

- **Contract:** Solidity 0.8.28 + OpenZeppelin 5, built and tested with **Hardhat 3** (`node:test` + **viem**)
- **App:** **React + TypeScript + Vite**, **wagmi v3** + viem, TanStack Query
- **Deploy:** deterministic **CREATE2** launch from the app itself (same address on Base and Base Sepolia). The site is published to GitHub Pages by **GitHub Actions**

## Contract

| | |
|---|---|
| Address (Base & Base Sepolia) | `0x70D247491c5affA15756c2179642351C22cfD41f` |
| Admin / fee recipient | `0x89c078659AAbB231DA92aFc4C8506ea1c52206d1` |
| Mint fee | 0.00002 ETH (admin can change it, hard cap 0.01 ETH) |
| Platform fee | 2.5% of sales and tips (hard cap 10%) |

The first visit after publishing shows a **Launch** screen. One transaction deploys the contract through the deterministic deployment proxy (`0x4e59b448…956C`). Use `?net=84532` for Base Sepolia.

## Development

```bash
npm install && npm --prefix web install
npm test               # contract tests (Hardhat 3 + viem)
npm run build          # compile + regenerate web/src/generated.ts (ABI, init code, address)
npm run web:dev        # run the app locally
```

Local browser testing against a Base-like chain: `npx hardhat node --network local`, deploy, then build the app with `VITE_E2E_RPC=http://127.0.0.1:8545 VITE_E2E_PIXBASE=<address>` and open it with `?as=<account>`.

Verify on BaseScan: add the repository secret `ETHERSCAN_API_KEY` and run the **Verify contract on BaseScan** workflow.

## License

MIT
