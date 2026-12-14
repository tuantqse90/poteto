// The tools offered to the model this turn: the CoinGecko Solana tools first (they answer prices, tokens, pools, holders,
// liquidity, trending and new pools), then Solana chain reads, the swap quote,
// and the Ask harness's third-party families (each only when its key is set; Solana-relevant ones only).
import { geckoTools } from "./gecko";
import { solanaTools } from "./solana/tools";
import { swapTool } from "./trade/tool";
import { chordTools } from "./chord/adapter";
import type { Tool } from "./types";

export function activeTools(): Tool[] {
  return [...geckoTools(), ...solanaTools, swapTool, ...chordTools()];
}

export function schemasOf(tools: Tool[]) {
  return tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } }));
}
