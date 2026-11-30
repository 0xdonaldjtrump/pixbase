export function About() {
  return (
    <div className="narrow prose">
      <h1>How PixBase works</h1>
      <h3>1. Your photo goes into the blockchain itself</h3>
      <p>Most NFTs only store a link to an image on IPFS or a web server. If that server goes away, the NFT shows nothing. PixBase writes the image bytes directly into Base: each photo is stored in small data contracts (the SSTORE2 pattern), and the NFT metadata, including the image, is built by the smart contract on request. No IPFS, no server.</p>
      <h3>2. The app makes the photo fit</h3>
      <p>Your browser crops, adjusts and compresses the photo (WebP or JPEG, up to ~47 KB) and removes hidden metadata such as GPS location. Nothing is uploaded anywhere except into your own transaction.</p>
      <h3>3. A standard NFT</h3>
      <p>Every photo is an ERC-721 token with EIP-2981 royalties and EIP-4906 metadata updates. It shows up in your wallet, on OpenSea and on BaseScan.</p>
      <h3>4. Built-in market and social</h3>
      <ul>
        <li><b>Sell & buy</b> straight in the app – no approval transaction needed. Creators get their royalty (0–10%) on every resale.</li>
        <li><b>Likes</b> and <b>comments</b> are saved on-chain.</li>
        <li><b>Tips</b> go straight to the creator.</li>
        <li><b>Gift mint</b> – mint a photo directly into a friend's wallet.</li>
      </ul>
      <h3>Fees</h3>
      <p>A small mint fee plus Base network gas (bigger photos use more gas). The platform keeps 2.5% of sales and tips. Payments go out in the same transaction; if a payment can't be delivered, it waits in the contract and the owner can withdraw it from their profile.</p>
      <h3>Wallets</h3>
      <p>Any browser wallet (MetaMask, Rabby, Base app, Coinbase Wallet) or a Base Account (smart wallet with a passkey).</p>
      <p className="muted small">Open source: <a href="https://github.com/0xdonaldjtrump/pixbase" target="_blank" rel="noreferrer">github.com/0xdonaldjtrump/pixbase</a></p>
    </div>
  );
}
