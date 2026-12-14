// The chat's swap tool: prices a buy or a sell on Solana through Jupiter and sets the trade ticket in the chat. It never executes.
import { ToolInputError, type Tool } from "../types";
import { TradeError } from "./amounts";
import { solQuote, solTokens } from "./solana";
import { isPubkey } from "../solana/tokens";

async function solMint(q: string): Promise<string> {
  const s = q.trim();
  if (isPubkey(s)) return s;
  const hit = (await solTokens()).find((t) => t.symbol.toLowerCase() === s.toLowerCase());
  if (!hit) throw new ToolInputError(`${q} is not a major Solana token; pass its mint address`);
  return hit.address;
}

export const swapTool: Tool = {
  name: "swap_quote",
  via: "trade",
  label: "Pricing the swap",
  description: "Price a swap the person wants to make on Solana (through Jupiter). Tokens by symbol (majors) or mint address; amount in whole tokens of the token paid. Returns the expected output, minimum, price impact and route, and sets the trade ticket in the chat; the person reviews and signs in their own wallet. Nothing is executed.",
  parameters: { type: "object", properties: {
    chain: { type: "string", enum: ["solana"] }, tokenIn: { type: "string", description: "Token paid: symbol or mint address" },
    tokenOut: { type: "string", description: "Token received: symbol or mint address" }, amount: { type: "string", description: "Amount of tokenIn, e.g. \"25\"" },
  }, required: ["tokenIn", "tokenOut", "amount"] },
  async run(a) {
    const chain = String(a.chain ?? "solana").toLowerCase();
    if (chain !== "solana") throw new ToolInputError("this app swaps on Solana only");
    try {
      const q = await solQuote(await solMint(String(a.tokenIn)), await solMint(String(a.tokenOut)), String(a.amount), 50);
      const card = { chain, tokenIn: q.tokenIn, tokenOut: q.tokenOut, amount: q.amountIn, amountOut: q.amountOut, minAmountOut: q.minAmountOut, priceImpactPct: q.priceImpactPct, route: q.route, provider: q.provider };
      return {
        data: { chain, provider: q.provider, pay: `${q.amountIn} ${q.tokenIn.symbol}`, receive: `${q.amountOut} ${q.tokenOut.symbol}`, minimumReceived: `${q.minAmountOut} ${q.tokenOut.symbol}`,
          priceImpactPct: q.priceImpactPct, route: q.route, feeBps: q.feeBps, slippageBps: q.slippageBps, tokenIn: q.tokenIn.address, tokenOut: q.tokenOut.address,
          note: "Price only. The trade ticket in the chat is set to this trade: the person reviews it and signs in their own wallet. Nothing has been executed; do not say it was." },
        sources: [],
        summary: `${q.amountIn} ${q.tokenIn.symbol} → ${q.amountOut} ${q.tokenOut.symbol} via ${q.provider}`,
        card,
      };
    } catch (e) {
      if (e instanceof TradeError) throw new ToolInputError(e.message);
      throw e;
    }
  },
};
