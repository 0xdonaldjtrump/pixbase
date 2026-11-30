import assert from "node:assert/strict";
import { describe, it, before } from "node:test";
import { network } from "hardhat";
import {
  parseEther, getAddress, toHex, type Hex,
} from "viem";

const { viem } = await network.connect();
const publicClient = await viem.getPublicClient();
const [admin, alice, bob, carol] = await viem.getWalletClients();

// a fake JPEG of n bytes (worst case for gas: random non-zero bytes)
function jpeg(n: number): Hex {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = 1 + Math.floor(Math.random() * 255);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff;
  return toHex(b);
}
function chunks(hex: Hex, size = 24_575): Hex[] {
  const raw = hex.slice(2);
  const out: Hex[] = [];
  for (let i = 0; i < raw.length; i += size * 2) out.push(("0x" + raw.slice(i, i + size * 2)) as Hex);
  return out;
}
async function rejects(p: Promise<unknown>, name: string) {
  await assert.rejects(p, (e: any) => String(e?.message ?? e).includes(name), `expected ${name}`);
}
const bal = (a: Hex) => publicClient.getBalance({ address: a });

describe("PixBase", () => {
  let pix: any;
  const FEE = parseEther("0.00002");
  const small = jpeg(2_000);

  before(async () => {
    pix = await viem.deployContract("PixBase", [admin.account.address]);
  });

  it("mints a photo stored on-chain and pays the fee to the admin", async () => {
    const before_ = await bal(admin.account.address);
    await pix.write.mint(["0x0000000000000000000000000000000000000000", "Sunset", 'A "quoted" desc\nline 2', 0, 500n, [small]], { account: alice.account, value: FEE });
    assert.equal(await bal(admin.account.address) - before_, FEE);
    assert.equal(getAddress(await pix.read.ownerOf([1n])), getAddress(alice.account.address));
    const [data, mime] = await pix.read.imageData([1n]);
    assert.equal(data, small);
    assert.equal(mime, "image/jpeg");
  });

  it("builds valid on-chain JSON metadata", async () => {
    const uri: string = await pix.read.tokenURI([1n]);
    const json = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());
    assert.equal(json.name, "Sunset #1");
    assert.equal(json.description, 'A "quoted" desc\nline 2');
    assert.ok(json.image.startsWith("data:image/jpeg;base64,"));
    assert.equal(Buffer.from(json.image.split(",")[1], "base64").toString("hex"), small.slice(2));
    assert.ok(json.attributes.some((a: any) => a.trait_type === "Royalty %" && a.value === 5));
    const c = JSON.parse(Buffer.from((await pix.read.contractURI()).split(",")[1], "base64").toString());
    assert.equal(c.name, "PixBase");
  });

  it("rejects low fee, bad image, bad title, too big", async () => {
    await rejects(pix.write.mint(["0x0000000000000000000000000000000000000000", "x", "", 0, 0n, [small]], { account: alice.account, value: FEE - 1n }), "FeeTooLow");
    await rejects(pix.write.mint(["0x0000000000000000000000000000000000000000", "x", "", 1, 0n, [small]], { account: alice.account, value: FEE }), "BadImage");
    await rejects(pix.write.mint(["0x0000000000000000000000000000000000000000", "", "", 0, 0n, [small]], { account: alice.account, value: FEE }), "BadTitle");
    await rejects(pix.write.mint(["0x0000000000000000000000000000000000000000", "x", "", 0, 2000n, [small]], { account: alice.account, value: FEE }), "BadRoyalty");
    await rejects(pix.write.mint(["0x0000000000000000000000000000000000000000", "x", "", 0, 0n, chunks(jpeg(50_000))], { account: alice.account, value: FEE }), "TooBig");
  });

  it("mints a 48 KB photo in 2 chunks within the Base per-tx gas cap", async () => {
    const big = jpeg(48_000);
    const hash = await pix.write.mint([bob.account.address, "Big one", "", 0, 0n, chunks(big)], { account: alice.account, value: FEE });
    const rc = await publicClient.waitForTransactionReceipt({ hash });
    console.log("      gas for 48 KB mint:", rc.gasUsed.toString());
    assert.ok(rc.gasUsed < 16_000_000n);
    assert.equal(getAddress(await pix.read.ownerOf([2n])), getAddress(bob.account.address), "gift mint");
    const [data] = await pix.read.imageData([2n]);
    assert.equal(data, big);
    await pix.read.tokenURI([2n]); // still renders
  });

  it("likes and comments", async () => {
    await pix.write.like([1n], { account: bob.account });
    await pix.write.like([1n], { account: carol.account });
    await pix.write.like([1n], { account: carol.account }); // unlike
    assert.equal((await pix.read.getPix([1n])).likes, 1);
    await pix.write.comment([1n, "Beautiful!"], { account: bob.account });
    await pix.write.comment([1n, "Wow"], { account: carol.account });
    const cs = await pix.read.getComments([1n, 0n, 10n]);
    assert.deepEqual(cs.map((c: any) => c.text), ["Wow", "Beautiful!"]);
    await rejects(pix.write.comment([1n, ""], { account: bob.account }), "BadText");
  });

  it("tips the creator minus platform fee", async () => {
    const a0 = await bal(alice.account.address), ad0 = await bal(admin.account.address);
    await pix.write.tip([1n], { account: bob.account, value: parseEther("1") });
    assert.equal(await bal(alice.account.address) - a0, parseEther("0.975"));
    assert.equal(await bal(admin.account.address) - ad0, parseEther("0.025"));
  });

  it("marketplace: list, buy with royalty, listing cleared on transfer", async () => {
    await pix.write.list([1n, parseEther("1")], { account: alice.account });
    assert.equal(await pix.read.listedCount(), 1n);
    await rejects(pix.write.buy([1n], { account: alice.account, value: parseEther("1") }), "OwnToken");
    await rejects(pix.write.buy([1n], { account: bob.account, value: parseEther("0.5") }), "WrongPrice");
    // first sale by creator: no royalty, 2.5 % fee
    const a0 = await bal(alice.account.address);
    await pix.write.buy([1n], { account: bob.account, value: parseEther("1") });
    assert.equal(await bal(alice.account.address) - a0, parseEther("0.975"));
    assert.equal(getAddress(await pix.read.ownerOf([1n])), getAddress(bob.account.address));
    assert.equal(await pix.read.listedCount(), 0n);
    // resale: 5 % royalty to creator alice
    await pix.write.list([1n, parseEther("2")], { account: bob.account });
    const a1 = await bal(alice.account.address), b1 = await bal(bob.account.address);
    await pix.write.buy([1n], { account: carol.account, value: parseEther("2") });
    assert.equal(await bal(alice.account.address) - a1, parseEther("0.1"));
    assert.equal(await bal(bob.account.address) - b1, parseEther("1.85"));
    const s = await pix.read.stats([bob.account.address]);
    assert.equal(s[1], 1); // sold
    // transfer clears listing
    await pix.write.list([1n, parseEther("3")], { account: carol.account });
    await pix.write.transferFrom([carol.account.address, alice.account.address, 1n], { account: carol.account });
    assert.equal(await pix.read.priceOf([1n]), 0n);
    assert.equal(await pix.read.listedCount(), 0n);
  });

  it("views: latest, tokensOf, createdBy, listings", async () => {
    const l = await pix.read.latest([0n, 10n]);
    assert.deepEqual(l.map((x: any) => x.id), [2n, 1n]);
    assert.deepEqual(await pix.read.createdBy([alice.account.address]), [1n, 2n]);
    assert.deepEqual(await pix.read.tokensOf([bob.account.address]), [2n]);
    await pix.write.list([2n, 5n], { account: bob.account });
    const ls = await pix.read.getListings([0n, 10n]);
    assert.equal(ls[0].id, 2n);
    assert.equal(ls[0].price, 5n);
  });

  it("admin: hide, settings, pause; others cannot", async () => {
    await rejects(pix.write.setHidden([2n, true], { account: bob.account }), "OwnableUnauthorizedAccount");
    await pix.write.setHidden([2n, true]);
    const [d] = await pix.read.imageData([2n]);
    assert.equal(d, "0x");
    const j = JSON.parse(Buffer.from((await pix.read.tokenURI([2n])).split(",")[1], "base64").toString());
    assert.ok(j.image.startsWith("data:image/svg+xml"));
    await pix.write.setSettings([parseEther("0.0001"), 300, 40_000, true]);
    await rejects(pix.write.mint(["0x0000000000000000000000000000000000000000", "x", "", 0, 0n, [small]], { account: alice.account, value: parseEther("0.0001") }), "Paused");
    await rejects(pix.write.setSettings([parseEther("1"), 300, 40_000, false]), "TooHigh");
    await pix.write.setSettings([FEE, 250, 48_000, false]);
  });

  it("burn by owner only", async () => {
    await rejects(pix.write.burn([2n], { account: alice.account }), "ERC721InsufficientApproval");
    await pix.write.burn([2n], { account: bob.account });
    await rejects(pix.read.ownerOf([2n]), "ERC721NonexistentToken");
    assert.equal(await pix.read.listedCount(), 0n);
  });
});
