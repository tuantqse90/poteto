<p align="center">
  <a href="https://poteto.189-31-40-205.sslip.io"><img src="docs/screens/home.png" alt="Poteto: ask before you buy" width="100%"></a>
</p>

<h1 align="center">Poteto AI Trading</h1>

<p align="center">
  Ask before you buy.<br>
  Paste a Solana token. Poteto checks it on CoinGecko, explains what it found, and lines up the swap for your own wallet.
</p>

<p align="center">
  <a href="https://poteto.189-31-40-205.sslip.io"><b>Live app</b></a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="docs/poteto-demo.mp4"><b>Demo video</b></a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="#run-it"><b>Run it</b></a>
</p>

Built for the Long Tail hackathon (CoinGecko API x Superteam), track Consumer Apps.

## What it does

Most people buy a token first and look it up after. Poteto puts the look-up in front of the buy button, in one screen,
for someone who has never read a block explorer.

Paste a token address, or tap one of the tokens trending on CoinGecko. Three things happen at once.

**1. A pre-buy check.** Nine lines, each a pass, a warning or a fail, with the figure behind it and one verdict on top:
Checks out, Be careful or High risk. What needs a look is listed first, with the reason in plain words.

**2. The chat does the research.** It runs lookups you can watch tick in (CoinGecko, GoPlus, Jupiter, a Solana RPC),
answers with the figures and lists every source.

**3. A trade ticket, in the chat.** Buy with USDC or SOL, or sell a quarter, a half or everything the connected wallet
holds. Jupiter quotes the route; the ticket shows the price impact, the minimum you get and the slippage, and carries
the check's verdict. Your wallet (Phantom, Solflare or Backpack) signs. Poteto never holds funds or keys.

![A token checked](docs/screens/check.png)

Or say the trade ("sell 2 million BONK for SOL"). The ticket moves into the answer, already set to it.

![A sale asked for in words](docs/screens/trade.png)

A token that launched four hours ago looks different:

![A high risk token](docs/screens/risk.png)

Ask for a list ("which tokens are trending and which look safest?") and every token the answer names gets its own
verdict. Tap one to open its check and its ticket.

<p align="center">
  <img src="docs/screens/list.png" alt="A list answer with a verdict per token" width="72%">
  <img src="docs/screens/phone.png" alt="The trade ticket on a phone" width="20.5%">
</p>

### The check

No model is involved: the same data always gives the same lines. The code is [`src/check.ts`](src/check.ts), about
eighty lines, and `GET /v1/check/:mint` returns it as JSON with a link to each CoinGecko request.

| Line | Pass | Warning | Fail |
|---|---|---|---|
| Liquidity, all pools | $100k or more | $20k or more | under $20k |
| Traded in 24 hours, all pools | $50k or more | $5k or more | under $5k |
| Trading since (oldest pool) | 7 days or more | 1 day or more | under a day |
| Holders | 1,000 or more | 200 or more | under 200 |
| Top 10 wallets | 30% or less | 50% or less | over 50% |
| Mint authority | renounced | active | |
| Freeze authority | renounced | active | |
| Sell block | none reported | | reported |
| CoinGecko trust score | 70 or more | 40 or more | under 40 |

A reported sell block or two failed lines is **High risk**. One failed line, three warnings, or fewer than five
passing lines is **Be careful**. Otherwise **Checks out**. A line CoinGecko has no figure for is shown as unknown and
never counts as a pass.

The check is a set of figures, not advice. "Checks out" means none of the nine lines failed and at least five passed.

## How the CoinGecko API is used

CoinGecko is the data source of the product. One client, [`src/coingecko.ts`](src/coingecko.ts), makes every call: the
key stays in a header on the server, answers are cached, identical requests in flight share one call, a per-minute budget
is enforced, and every answer keeps the request it came from. `GET /v1/market/usage` shows the calls per endpoint since
the server started.

| Endpoint | Where it is used |
|---|---|
| `/onchain/networks/solana/tokens/{mint}/pools` | The pre-buy check: liquidity and 24 hour volume over every pool, the age of the oldest pool. The token card: price, change, market cap. |
| `/onchain/networks/solana/tokens/{mint}/info` | The pre-buy check: holders, top 10 share, mint and freeze authority, sell block, trust score. |
| `/onchain/networks/solana/trending_pools` | The tokens in orbit on the home page, the Trending suggestions, chat: `gecko_trending`, `gecko_pulse`. |
| `/onchain/networks/solana/new_pools` | The New suggestions: what launched in the last minutes. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` | The 48 hour line on the token card. Chat: `gecko_candles`, `gecko_why_moved`. |
| `/onchain/simple/networks/solana/token_price/{mints}` | Chat: `gecko_price`, `gecko_price_guard`. |
| `/onchain/networks/solana/tokens/{mint}`, `/tokens/multi/{mints}` | Chat: token memo, comparisons, wallet x-ray. |
| `/onchain/networks/solana/tokens/{mint}/top_holders`, `/holders_chart` | Chat: holder ledger and holder history. |
| `/onchain/networks/solana/pools/{pool}`, `/pools/{pool}/trades` | Chat: liquidity map, swap planning, recent trades and flow. |
| `/onchain/pools/megafilter` | Chat: screening new pools, the clean volume board, venue volume. |
| `/coins/markets`, `/coins/{id}`, `/search/trending`, `/coins/categories`, `/global` | The Solana suggestions. Chat: coins outside Solana, sectors, the global market. |

The chat has 19 Solana tools built on these endpoints ([`src/gecko/`](src/gecko)). Each fact a tool returns carries the
number of the request it came from, and the sources are listed beside the answer.

Attribution is on the page next to the data ("Data by CoinGecko"), on the check card with a link to each request, and
in every `/v1/market` and `/v1/check` answer.

## How Solana is used

- **Every check is a Solana token.** A mint address is the only input.
- **The swap.** `GET /v1/trade/quote` asks Jupiter for a route. `POST /v1/trade/sol/build` returns an unsigned
  versioned transaction for the wallet's public key. The wallet signs it in the browser. `POST /v1/trade/sol/send`
  relays the signed transaction through a Solana RPC and `GET /v1/trade/sol/status` follows its signature until it
  confirms. The server only relays what it built and never sees a key.
- **The wallet's balances.** `GET /v1/trade/sol/balances` reads the wallet's SOL and its token accounts (Token and
  Token-2022) in one `getMultipleAccounts` call. The Sell side of the ticket sizes 25%, 50% and Max from it, and keeps
  0.01 SOL back for fees when SOL is what is sold.
- **More than one RPC.** `SOLANA_RPC_URL` takes several addresses separated by commas. When one refuses (rate limit,
  server error, timeout) the next is tried, and the one that answered goes first for five minutes
  ([`src/rpc/solana.ts`](src/rpc/solana.ts)).
- **On-chain reads in the chat.** Token supply and authorities, wallet balances, account and transaction lookups go
  to a Solana RPC ([`src/solana/`](src/solana)).

## What is new here

Poteto stands on earlier work of mine and says so. The chat harness (model loop, tool registry, Jupiter swap lane)
existed before the hackathon. The CoinGecko client and its chat tools were built this December for Receipts, my entry
in the AI Agents track, which is a different product: autonomous trading agents with a public record.

Poteto shares that engine and nothing else. What was built for Poteto and exists only here:

- **The pre-buy check**: [`src/check.ts`](src/check.ts), [`src/checkRoutes.ts`](src/checkRoutes.ts), its tests in
  [`test/check.test.ts`](test/check.test.ts).
- **A verdict for every token an answer names**: the CoinGecko tools hand their tokens to the page
  (`tokenChips` in [`src/gecko/index.ts`](src/gecko/index.ts)), which checks each one.
- **The trade ticket in the chat**, tied to the check: buy and sell, wallet balances, slippage, Solana wallet signing
  ([`public/swap.js`](public/swap.js), `solBalances` in [`src/trade/solana.ts`](src/trade/solana.ts)). The chat sets it
  when a trade is asked for in words.
- **The whole interface**: [`public/`](public), written from scratch, with its own mascot.
- **A lean server**: chat, check, swap and market data only. Agents, the marketplace, payments and sign-in are gone.
  Sessions get free asks, with daily caps per network address ([`src/store.ts`](src/store.ts)).

## Run it

Needs [Bun](https://bun.sh) 1.3 or later.

```bash
bun install
cp .env.example .env      # add COINGECKO_API_KEY and LLM_API_KEY
bun run dev               # http://localhost:8811
```

Without an LLM key the check, the token card and the trade ticket still work; the chat answers with an error.
Without a CoinGecko key the app falls back to the public endpoints at a low rate limit.

```bash
bun test                  # 507 tests
bun run typecheck
docker compose -f deploy/compose.yml up -d --build    # one container on 127.0.0.1:7715
```

## API

| Route | What it returns |
|---|---|
| `GET /v1/check/:mint` | The pre-buy check: verdict, nine lines, the two CoinGecko requests behind them. |
| `POST /v1/ask` | The chat, as server-sent events: each lookup as it starts and returns, then the answer. Header `X-Session`. |
| `GET /v1/market/trending`, `/new`, `/token/:mint`, `/pool/:pool/ohlcv`, `/usage` | Market data from CoinGecko. |
| `GET /v1/suggest?cat=trending\|new\|solana` | Questions written from live data. |
| `GET /v1/trade/quote`, `POST /v1/trade/sol/build`, `/sol/send`, `GET /v1/trade/sol/status` | The swap. |
| `GET /v1/trade/sol/balances?owner=&mints=` | SOL and token balances of a wallet, for the Sell side of the ticket. |
| `POST /v1/share`, `GET /v1/share/:id` | A chat shared by link. |

## Limits

- Trading needs a Solana wallet extension in the browser. There is no embedded wallet.
- A signed swap going through on mainnet has not been tested with real funds. The quote, the build, the wallet prompt
  and the balance read are tested against mainnet; send and confirm use the same relay as the project this one came
  from.
- The live site reads Solana through free public RPC endpoints, which rate limit. Set `SOLANA_RPC_URL` to a keyed
  endpoint for steady trading.
- Sell block is whatever CoinGecko reports and is often unknown.
- A browser session gets a fixed number of questions. Chats are kept in the browser, not on the server.
