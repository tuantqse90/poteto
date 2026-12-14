import { afterEach, describe, expect, it } from "bun:test";
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { fromRaw, toRaw } from "../src/trade/amounts";
import { _test, pickable, setJupiterFetch, solBalances, solQuote, solSend } from "../src/trade/solana";
import { offensiveName } from "../src/tokenNames";
import { setSolanaFetch } from "../src/rpc/solana";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
afterEach(() => { setJupiterFetch(null); setSolanaFetch(null); });

describe("amounts", () => {
  it("decimal strings to raw and back, no floats", () => {
    expect(toRaw("0.1", 6)).toBe("100000");
    expect(toRaw("25", 9)).toBe("25000000000");
    expect(toRaw("1.23456789", 6)).toBe("1234567");
    expect(fromRaw("3677976983845065", 18)).toBe("0.003677976983845065");
    expect(fromRaw("100000", 6)).toBe("0.1");
    expect(fromRaw("5000000", 6)).toBe("5");
    expect(() => toRaw("0", 6)).toThrow();
    expect(() => toRaw("-1", 6)).toThrow();
    expect(() => toRaw("1e5", 6)).toThrow();
  });
});

function unsignedTx(): { tx: VersionedTransaction; payer: Keypair } {
  const payer = Keypair.generate();
  const msg = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: "11111111111111111111111111111111",
    instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: new PublicKey("4azvt8Lo1pDmxhJ5FEJsAGX3fa1FwB51pgeA36ziaj41"), lamports: 1 })] }).compileToV0Message();
  return { tx: new VersionedTransaction(msg), payer };
}

describe("Solana relay only sends what the server built", () => {
  it("refuses a transaction it did not build", async () => {
    const { tx, payer } = unsignedTx();
    tx.sign([payer]);
    await expect(solSend(Buffer.from(tx.serialize()).toString("base64"))).rejects.toThrow("only relays swaps it prepared");
  });
  it("refuses an unsigned one it built, sends a signed one through the app's RPC", async () => {
    const { tx, payer } = unsignedTx();
    _test.built.set(_test.messageHash(tx), Date.now());
    await expect(solSend(Buffer.from(tx.serialize()).toString("base64"))).rejects.toThrow("not signed");
    tx.sign([payer]);
    let method = "";
    setSolanaFetch(async (_u, init) => { method = JSON.parse(String(init?.body)).method; return json({ jsonrpc: "2.0", id: 1, result: "SIG123" }); });
    expect(await solSend(Buffer.from(tx.serialize()).toString("base64"))).toEqual({ signature: "SIG123" });
    expect(method).toBe("sendTransaction");
  });
  it("not a transaction at all", async () => {
    await expect(solSend("bm90IGEgdHg=")).rejects.toThrow();
  });
});

describe("Solana quote", () => {
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", SOL = "So11111111111111111111111111111111111111112";
  const jupiter = (quote: object) => setJupiterFetch(async (u) => {
    if (u.includes("/tokens/v2/search")) {
      const q = decodeURIComponent(u.split("query=")[1]);
      return json([{ id: USDC, symbol: "USDC", name: "USD Coin", decimals: 6, icon: null }, { id: SOL, symbol: "SOL", name: "Wrapped SOL", decimals: 9, icon: null }].filter((t) => q.includes(t.id)));
    }
    return json(quote);
  });
  it("normalizes amounts, impact in percent, route labels, and remembers the quote by id", async () => {
    jupiter({ inputMint: USDC, outputMint: SOL, inAmount: "10000000", outAmount: "82622411", otherAmountThreshold: "82209299", priceImpactPct: "0.0004",
      routePlan: [{ swapInfo: { label: "Orca" } }, { swapInfo: { label: "Orca" } }, { swapInfo: { label: "Raydium" } }] });
    const q = await solQuote(USDC, SOL, "10", 50);
    expect(q).toMatchObject({ amountIn: "10", amountOut: "0.082622411", minAmountOut: "0.082209299", priceImpactPct: 0.04, route: ["Orca", "Raydium"], provider: "Jupiter" });
    expect(_test.quotes.has(q.quoteId)).toBe(true);
  });
  it("rejects a quote for a different amount than asked", async () => {
    jupiter({ inputMint: USDC, outputMint: SOL, inAmount: "999", outAmount: "1", otherAmountThreshold: "1", routePlan: [] });
    await expect(solQuote(USDC, SOL, "10", 50)).rejects.toThrow("different quote");
  });
});

describe("Solana token picker search", () => {
  const tok = (address: string, symbol: string, name: string, verified = false) => ({ address, symbol, name, decimals: 6, logoURI: null, verified });
  const REAL = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  it("drops slur names and unverified copies of a verified token; keeps the rest in Jupiter's order", () => {
    const list = [tok(REAL, "Bonk", "Bonk", true), tok("BonK1YhkXEGLZzwtcvRTip3gAL9nCeQD7ppZBLXhtTs", "bonkSOL", "Bonk SOL", true),
      tok("2Af4nXa1jTVuS1Z3MtvP2wbQydkFd3qzPMWMH9LTuQhp", "BONKCAT", "BONKCAT"), tok("6yXrf3KvKmVqTaKZxaJm1Y2dfeyX4Rz1DjzqVmkd3LA1", "NONK", "Nigga Bonk"),
      tok("7oTB3NqPkf4JjX6vzzZt1bJt4tnDnmHZw4Y7Cdr9LxyZ", "Bonk", "Bonk"), tok("6YDnXBwEVQmmNWT5r1ZYuw1sgjmYzcK8AR8NyhcEbonk", "bonk", "bonk ")];
    expect(pickable(list, "BONK").map((t) => t.symbol)).toEqual(["Bonk", "bonkSOL", "BONKCAT"]);
    expect(pickable(list.slice(3, 4), list[3]!.address)).toHaveLength(1); // a pasted mint is shown whatever it is called
  });
  it("offensiveName: folds case, spacing and digit swaps; one-g Niger / Nigeria and words that contain a short slur pass", () => {
    for (const s of ["Nigga Bonk", "N I G G A", "n1gg@", "FAG", "faggot coin", "Hitler Inu"]) expect(offensiveName(s)).toBe(true);
    for (const s of ["Bonk", "Niger Delta", "nigeria", "spicy", "raccoon", "Fagin", "Agency"]) expect(offensiveName(s)).toBe(false);
  });
});

describe("wallet balances for the ticket", () => {
  const OWNER = "4azvt8Lo1pDmxhJ5FEJsAGX3fa1FwB51pgeA36ziaj41";
  const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"), TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  const ata = (mint: string) => PublicKey.findProgramAddressSync([new PublicKey(OWNER).toBuffer(), TOKEN.toBuffer(), new PublicKey(mint).toBuffer()], ATA)[0].toBase58();
  const acct = (mint: string, owner: string, amount: string, decimals: number) => ({ lamports: 2039280, data: { program: "spl-token", parsed: { type: "account", info: { mint, owner, tokenAmount: { amount, decimals } } } } });
  it("one call: SOL from the wallet account, each token from its associated account, nothing held is zero", async () => {
    _test.held.clear();
    let asked: string[] = [], method = "";
    setSolanaFetch(async (_u, init) => {
      const body = JSON.parse(String(init?.body));
      method = body.method; asked = body.params[0];
      const value = asked.map((k: string) => (k === OWNER ? { lamports: 1_234_567_890, data: ["", "base64"] } : k === ata(BONK) ? acct(BONK, OWNER, "200000000", 5) : null));
      return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value } });
    });
    const b = await solBalances(OWNER, [BONK, USDC, "So11111111111111111111111111111111111111112"]);
    expect(method).toBe("getMultipleAccounts");
    expect(asked).toHaveLength(5); // the wallet, then two programs for each of the two mints; wrapped SOL is not asked for
    expect(asked[1]).toBe(ata(BONK));
    expect(b.sol).toEqual({ raw: "1234567890", decimals: 9, amount: "1.23456789" });
    expect(b.tokens[BONK]).toEqual({ raw: "200000000", decimals: 5, amount: "2000" });
    expect(b.tokens[USDC]).toEqual({ raw: "0", decimals: 0, amount: "0" });
    expect(Object.keys(b.tokens)).toHaveLength(2);
  });
  it("does not count an account of another owner or another mint", async () => {
    _test.held.clear();
    setSolanaFetch(async (_u, init) => {
      const body = JSON.parse(String(init?.body));
      const value = (body.params[0] as string[]).map((k) => (k === OWNER ? null : k === ata(BONK) ? acct(BONK, "11111111111111111111111111111111", "5", 5) : k === ata(USDC) ? acct(BONK, OWNER, "7", 5) : null));
      return json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value } });
    });
    const b = await solBalances(OWNER, [BONK, USDC]);
    expect(b.sol.amount).toBe("0"); // a wallet that was never funded has no account
    expect(b.tokens[BONK].raw).toBe("0");
    expect(b.tokens[USDC].raw).toBe("0");
  });
  it("refuses what is not an address", async () => {
    await expect(solBalances("nope", [BONK])).rejects.toThrow("wallet must be a Solana address");
    await expect(solBalances(OWNER, ["nope"])).rejects.toThrow("mints must be Solana mint addresses");
  });
});

describe("Solana RPC: the next address when one refuses", () => {
  const OWNER = "4azvt8Lo1pDmxhJ5FEJsAGX3fa1FwB51pgeA36ziaj41";
  const ok = (body: any) => json({ jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: [{ lamports: 5 }] } });
  it("a refusal moves on, and the address that answered is asked first from then on", async () => {
    const { resetSolanaEndpoints } = await import("../src/rpc/solana");
    resetSolanaEndpoints(); _test.held.clear();
    const was = process.env.SOLANA_RPC_URL;
    process.env.SOLANA_RPC_URL = "https://one.example, https://two.example";
    try {
      const seen: string[] = [];
      setSolanaFetch(async (u, init) => { seen.push(u); return u.includes("one.") ? json({ error: "busy" }, 429) : ok(JSON.parse(String(init?.body))); });
      expect((await solBalances(OWNER, [])).sol.raw).toBe("5");
      expect(seen).toEqual(["https://one.example", "https://two.example"]);
      _test.held.clear();
      expect((await solBalances(OWNER, [])).sol.raw).toBe("5");
      expect(seen.slice(2)).toEqual(["https://two.example"]); // not the refusing one again
    } finally {
      if (was === undefined) delete process.env.SOLANA_RPC_URL; else process.env.SOLANA_RPC_URL = was;
      resetSolanaEndpoints();
    }
  });
});
