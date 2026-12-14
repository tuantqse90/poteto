// Every setting comes from the environment and is read per call, so tests and a late .env edit both count.
const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const num = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
};

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const config = {
  appName: () => env("APP_NAME", "Poteto"),
  /** Where this deployment is served: used in links the app hands out. */
  publicUrl: () => env("PUBLIC_URL", "http://localhost:8811").replace(/\/+$/, ""),
  port: () => num("PORT", 8811),
  /** Solana mainnet RPC for chain reads and for relaying a swap the person signed. */
  /** One address, or several separated by commas: the next one is tried when one refuses or times out. */
  solanaRpcUrls: () => env("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com,https://solana-rpc.publicnode.com").split(",").map((u) => u.trim()).filter(Boolean),
  solanaRpcUrl: () => config.solanaRpcUrls()[0] ?? "https://api.mainnet-beta.solana.com",
  llmKey: () => env("LLM_API_KEY"),
  llmBaseUrl: () => env("LLM_BASE_URL", "https://api.deepseek.com"),
  llmModel: () => env("LLM_MODEL", "deepseek-flash"),
  /** Chord's public Solana market API, an optional source for the swap tape by wallet. "off" disables it. */
  chordApi: () => {
    const v = env("CHORD_API", "https://api.getchord.xyz");
    return v === "off" ? "" : v.replace(/\/$/, "");
  },
  /** Sent as X-API-Key on every call to CHORD_API when set. Unset = anonymous calls. */
  chordApiKey: () => env("CHORD_API_KEY"),
  /** Asks a session gets. UNLIMITED_ASKS=1 lifts the limit. */
  freeAsks: () => num("FREE_ASKS", 10),
  unlimitedAsks: () => env("UNLIMITED_ASKS") === "1",
  /** Asks a day from one network address, and from everyone together: the model key is not free. */
  asksPerAddressDaily: () => num("ASKS_PER_ADDRESS_DAILY", 80),
  asksDaily: () => num("ASKS_DAILY", 3000),
  dbPath: () => env("DB_PATH", "data/poteto.db"),
};

/** A provider's public name from its URL: never the full host (paid endpoints carry an account-specific subdomain). */
export function providerName(url: string): string {
  let host = "";
  try { host = new URL(url).host.toLowerCase(); } catch { return "RPC"; }
  if (host.endsWith("quiknode.pro")) return "QuickNode";
  if (host.endsWith("helius-rpc.com")) return "Helius";
  if (host.endsWith("drpc.org")) return "dRPC";
  if (host.endsWith("alchemy.com")) return "Alchemy";
  if (host === "api.mainnet-beta.solana.com") return "Solana public RPC";
  return "RPC";
}

/** The provider a tool's reads really go to, as shown on the page. */
export function viaLabel(via: "solana" | "trade" | "ext", provider?: string): string {
  if (via === "ext") return provider ?? "Third-party API";
  if (via === "trade") return "Jupiter";
  const name = providerName(config.solanaRpcUrl());
  return /public/i.test(name) ? "Solana RPC" : `${name} · Solana`;
}

/** Headers for every request to Chord's API: a browser User-Agent (Cloudflare refuses bare clients) and the key. */
export const chordHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
  const key = config.chordApiKey();
  return { "User-Agent": "Mozilla/5.0 (compatible; poteto)", ...(key ? { "X-API-Key": key } : {}), ...extra };
};
