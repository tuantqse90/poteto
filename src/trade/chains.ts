// Swaps run on Solana through Jupiter.
export type TradeChain = "solana";
export const TRADE_CHAINS: TradeChain[] = ["solana"];

/** verified: Jupiter's own mark; the swap card shows it next to the symbol */
export type TradeToken = { address: string; symbol: string; name: string; decimals: number; logoURI: string | null; verified?: boolean };
