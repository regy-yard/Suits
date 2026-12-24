"use client";

import { FormEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { chipMoney, chipsToDollarInput, dollarsToChips, money, signedMoney, type Card, type TableState } from "./types";

const CHIPS_PER_DOLLAR = 100;

type Session = { inviteToken: string; playerToken: string; hostToken?: string };

const RANKS: Record<number, string> = { 11: "J", 12: "Q", 13: "K", 14: "A" };
const SUITS: Record<Card["suit"], string> = { s: "♠", h: "♥", d: "♦", c: "♣" };
const DRINK_KINDS = ["martini", "rocks", "pint", "bottle", "highball", "coupe"] as const;
type DrinkKind = (typeof DRINK_KINDS)[number];

function rankText(rank: number): string {
  return RANKS[rank] ?? String(rank);
}

function sessionKey(invite: string) {
  return `suits:${invite}`;
}

function readSession(invite: string): Session | null {
  try {
    const raw = localStorage.getItem(sessionKey(invite));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function writeSession(session: Session) {
  localStorage.setItem(sessionKey(session.inviteToken), JSON.stringify(session));
}

function inviteFromPath(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/t\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function api<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function drinkForSeat(tableId: string, seat: number): DrinkKind {
  let hash = 2166136261;
  const key = `${tableId}:${seat}`;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return DRINK_KINDS[(hash >>> 0) % DRINK_KINDS.length];
}

function SeatDrink({ kind }: { kind: DrinkKind }) {
  return (
    <div className={`seat-drink drink-${kind}`} aria-hidden="true">
      <span className="coaster" />
      <svg className="drink-glass" viewBox="0 0 48 64">
        {kind === "martini" && (
          <>
            <path d="M6 8h36L24 34 6 8Z" fill="#e7f6f4" stroke="#fffaf0" strokeWidth="1.6" />
            <path d="M11 12h26L24 30 11 12Z" fill="#b7d7a4" />
            <circle cx="24" cy="18" r="3" fill="#5d7a2e" />
            <path d="M25.5 16.2c1.4-.2 2.2.8 1.6 1.8" stroke="#f0d7a2" strokeWidth="0.8" fill="none" />
            <path d="M24 34v16" stroke="#fffaf0" strokeWidth="1.8" />
            <path d="M14 52h20" stroke="#fffaf0" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
        {kind === "rocks" && (
          <>
            <path d="M10 16h28l-2.2 34H12.2L10 16Z" fill="#fffaf0" opacity="0.2" stroke="#fffaf0" strokeWidth="1.6" />
            <path d="M13 28h22l-1.4 20H14.4L13 28Z" fill="#c56a1c" />
            <rect x="17" y="31" width="8" height="8" rx="1.2" fill="#fffaf0" opacity="0.7" />
            <rect x="24" y="34" width="7" height="7" rx="1.2" fill="#fffaf0" opacity="0.45" />
            <path d="M30 18c4 1 5 5 2 8" stroke="#e0a24a" strokeWidth="1.8" fill="none" />
          </>
        )}
        {kind === "pint" && (
          <>
            <path d="M12 8h24l-2.5 42H14.5L12 8Z" fill="#fffaf0" opacity="0.18" stroke="#fffaf0" strokeWidth="1.6" />
            <path d="M15 24h18l-1.6 24H16.6L15 24Z" fill="#d4922a" />
            <path d="M14 16h20c0 6-2 9-10 9s-10-3-10-9Z" fill="#f7f1e4" />
            <path d="M18 12h4" stroke="#fffaf0" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
          </>
        )}
        {kind === "bottle" && (
          <>
            <path d="M19 6h10v10l4 6v32H15V22l4-6V6Z" fill="#5c3012" stroke="#f0d7a2" strokeWidth="1.3" />
            <path d="M17 28h14v14H17z" fill="#e4c36a" />
            <path d="M20 32h8" stroke="#6b3a16" strokeWidth="1.2" />
            <rect x="19" y="3" width="10" height="4" rx="0.8" fill="#d9c48a" />
            <path d="M18 24h3v26" stroke="#f6e2b0" strokeWidth="1" opacity="0.35" />
          </>
        )}
        {kind === "highball" && (
          <>
            <path d="M14 6h20v46H14V6Z" fill="#fffaf0" opacity="0.16" stroke="#fffaf0" strokeWidth="1.6" />
            <path d="M16 20h16v30H16V20Z" fill="#e0b24a" />
            <circle cx="28" cy="16" r="4.2" fill="#d5e7a0" stroke="#5d7a2e" strokeWidth="1" />
            <path d="M30 6v28" stroke="#fffaf0" strokeWidth="1.4" />
            <rect x="18" y="26" width="6" height="6" rx="1" fill="#fffaf0" opacity="0.45" />
          </>
        )}
        {kind === "coupe" && (
          <>
            <path d="M6 12c0 13 7 20 18 20s18-7 18-20H6Z" fill="#f8d5dc" stroke="#fffaf0" strokeWidth="1.6" />
            <path d="M10 15c1.5 9 6 14 14 14s12.5-5 14-14H10Z" fill="#c43b62" />
            <circle cx="24" cy="18" r="2.4" fill="#6d1428" />
            <path d="M24 32v16" stroke="#fffaf0" strokeWidth="1.8" />
            <path d="M14 50h20" stroke="#fffaf0" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
      </svg>
    </div>
  );
}

function PlayingCard({ card, faceDown }: { card?: Card | null; faceDown?: boolean }) {
  if (faceDown || !card) return <div className="card back" aria-hidden="true" />;
  const red = card.suit === "h" || card.suit === "d";
  return (
    <div className={`card ${red ? "red" : "black"}`}>
      <span className="card-rank">{rankText(card.rank)}</span>
      <span className="card-suit">{SUITS[card.suit]}</span>
    </div>
  );
}

function HoleCards({ cards, revealed }: { cards: Card[]; revealed: boolean }) {
  const [peek, setPeek] = useState(false);
  const show = revealed || peek;

  const start = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setPeek(true);
  };
  const stop = () => setPeek(false);

  if (cards.length === 0) return null;
  return (
    <div
      className="hole"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="hole-cards">
        {cards.map((card, index) => (
          <PlayingCard key={index} card={card} faceDown={!show} />
        ))}
      </div>
      <p>{revealed ? "Showdown" : show ? "Release to hide" : "Hold to peek"}</p>
    </div>
  );
}

export function App({ initialInvite = null }: { initialInvite?: string | null }) {
  const [invite, setInvite] = useState<string | null>(initialInvite);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(initialInvite === null);

  useEffect(() => {
    const current = inviteFromPath() ?? initialInvite;
    setInvite(current);
    setSession(current ? readSession(current) : null);
    setReady(true);
    const onPop = () => {
      const next = inviteFromPath();
      setInvite(next);
      setSession(next ? readSession(next) : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [initialInvite]);

  const openTable = (next: Session) => {
    writeSession(next);
    window.history.pushState({}, "", `/t/${next.inviteToken}`);
    setInvite(next.inviteToken);
    setSession(next);
  };

  if (!ready) return <main className="shell">Opening table…</main>;
  if (!invite) return <Home onOpen={openTable} />;
  return <TableScreen invite={invite} session={session} onJoined={openTable} />;
}

function Home({ onOpen }: { onOpen: (session: Session) => void }) {
  const [mode, setMode] = useState<"create" | "join">("create");
  return (
    <main className="shell home">
      <header className="brand">
        <p className="eyebrow">Private table</p>
        <h1>Suits</h1>
        <p>A private cash game. No accounts. Share the invite, sit down, and play.</p>
      </header>
      <div className="tabs">
        <button className={mode === "create" ? "on" : ""} onClick={() => setMode("create")}>
          Host a table
        </button>
        <button className={mode === "join" ? "on" : ""} onClick={() => setMode("join")}>
          Join with a code
        </button>
      </div>
      {mode === "create" ? <CreateForm onOpen={onOpen} /> : <JoinCodeForm onOpen={onOpen} />}
    </main>
  );
}

function CreateForm({ onOpen }: { onOpen: (session: Session) => void }) {
  const [name, setName] = useState("Friday table");
  const [hostName, setHostName] = useState("");
  const [buyIn, setBuyIn] = useState("20");
  const [startingStack, setStartingStack] = useState("20.00");
  const [smallBlind, setSmallBlind] = useState("0.10");
  const [bigBlind, setBigBlind] = useState("0.20");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const syncFromBuyIn = (value: string) => {
    const dollars = Number(value);
    if (!Number.isFinite(dollars) || dollars <= 0) return;
    const big = Math.max(0.02, Math.round(dollars) / 100);
    setStartingStack(dollars.toFixed(2));
    setBigBlind(big.toFixed(2));
    setSmallBlind((Math.max(0.01, Math.floor(big * 50) / 100)).toFixed(2));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await api<{ inviteToken: string; playerToken: string; hostToken: string }>("/api/tables", {
        name,
        hostName,
        buyInDollars: Number(buyIn),
        chipsPerDollar: CHIPS_PER_DOLLAR,
        startingStack: dollarsToChips(Number(startingStack), CHIPS_PER_DOLLAR),
        smallBlind: dollarsToChips(Number(smallBlind), CHIPS_PER_DOLLAR),
        bigBlind: dollarsToChips(Number(bigBlind), CHIPS_PER_DOLLAR),
      });
      onOpen(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the table");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <label>
        Table name
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={32} required />
      </label>
      <label>
        Your display name
        <input value={hostName} onChange={(event) => setHostName(event.target.value)} maxLength={20} required />
      </label>
      <div className="grid-2">
        <label>
          Buy-in (dollars)
          <input
            inputMode="decimal"
            value={buyIn}
            onChange={(event) => {
              setBuyIn(event.target.value);
              syncFromBuyIn(event.target.value);
            }}
            required
          />
        </label>
        <label>
          Starting stack (dollars)
          <input inputMode="decimal" value={startingStack} onChange={(event) => setStartingStack(event.target.value)} />
        </label>
        <label>
          Small blind (dollars)
          <input inputMode="decimal" value={smallBlind} onChange={(event) => setSmallBlind(event.target.value)} />
        </label>
        <label>
          Big blind (dollars)
          <input
            inputMode="decimal"
            value={bigBlind}
            onChange={(event) => {
              setBigBlind(event.target.value);
              const big = Number(event.target.value);
              if (Number.isFinite(big) && big > 0) setSmallBlind((Math.max(0.01, big / 2)).toFixed(2));
            }}
          />
        </label>
      </div>
      <p className="hint">A buy-in puts that same dollar amount on the table. Default blinds are 0.5% and 1% of the buy-in. You can change these before the first hand.</p>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? "Opening…" : "Create table"}
      </button>
    </form>
  );
}

function JoinCodeForm({ onOpen }: { onOpen: (session: Session) => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      const joined = await api<{ inviteToken: string; playerToken: string }>("/api/join", { code, name });
      onOpen(joined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join");
    }
  };
  return (
    <form className="panel" onSubmit={submit}>
      <label>
        Table code
        <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} maxLength={6} required />
      </label>
      <label>
        Display name
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={20} required />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="primary">Sit down</button>
    </form>
  );
}

function TableScreen({
  invite,
  session,
  onJoined,
}: {
  invite: string;
  session: Session | null;
  onJoined: (session: Session) => void;
}) {
  const [lobby, setLobby] = useState<{ name: string; closed: boolean; buyInCents: number; code: string } | null>(null);
  const [missing, setMissing] = useState("");
  const [name, setName] = useState("");
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    api<{ name: string; closed: boolean; buyInCents: number; code: string }>(`/api/tables/${invite}`)
      .then(setLobby)
      .catch((err: Error) => setMissing(err.message));
  }, [invite]);

  if (missing) {
    return (
      <main className="shell">
        <h1>Table not found</h1>
        <p>{missing}</p>
      </main>
    );
  }
  if (!lobby) return <main className="shell">Opening table…</main>;
  if (lobby.closed && !session) {
    return (
      <main className="shell">
        <h1>{lobby.name}</h1>
        <p>This table is closed. The invite link no longer seats anyone.</p>
      </main>
    );
  }
  if (!session) {
    return (
      <main className="shell">
        <header className="brand">
          <p className="eyebrow">Invite</p>
          <h1>{lobby.name}</h1>
          <p>
            Buy-in {money(lobby.buyInCents)}. Code {lobby.code}.
          </p>
        </header>
        <form
          className="panel"
          onSubmit={async (event) => {
            event.preventDefault();
            setJoinError("");
            try {
              const joined = await api<{ inviteToken: string; playerToken: string }>("/api/join", { inviteToken: invite, name });
              onJoined(joined);
            } catch (err) {
              setJoinError(err instanceof Error ? err.message : "Could not join");
            }
          }}
        >
          <label>
            Display name
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={20} required />
          </label>
          {joinError && <p className="error">{joinError}</p>}
          <button className="primary">Sit down</button>
        </form>
      </main>
    );
  }
  return <LiveTable session={session} />;
}

function LiveTable({ session }: { session: Session }) {
  const [state, setState] = useState<TableState | null>(null);
  const [host, setHost] = useState(Boolean(session.hostToken));
  const [error, setError] = useState("");
  const [raiseTo, setRaiseTo] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const offsetRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() + offsetRef.current), 250);
    return () => window.clearInterval(timer);
  }, []);

  const applyPlay = (message: { state?: TableState; host?: boolean; error?: string }) => {
    if (message.error) {
      setError(message.error);
      return;
    }
    if (!message.state) return;
    offsetRef.current = message.state.serverNow - Date.now();
    setHost(Boolean(message.host));
    setState(message.state);
  };

  useEffect(() => {
    let closed = false;
    const sync = async () => {
      if (closed || busyRef.current) return;
      busyRef.current = true;
      try {
        const message = await api<{ state?: TableState; host?: boolean; error?: string }>("/api/play", {
          type: "sync",
          inviteToken: session.inviteToken,
          playerToken: session.playerToken,
          hostToken: session.hostToken,
        });
        if (!closed) applyPlay(message);
      } catch (err) {
        if (!closed) setError(err instanceof Error ? err.message : "Could not reach the table");
      } finally {
        busyRef.current = false;
      }
    };
    void sync();
    const timer = window.setInterval(() => void sync(), 500);
    return () => {
      closed = true;
      window.clearInterval(timer);
    };
  }, [session.inviteToken, session.playerToken, session.hostToken]);

  useEffect(() => {
    if (state?.legal) setRaiseTo(state.legal.minTo);
  }, [state?.legal?.minTo, state?.toActId]);

  const send = (payload: Record<string, unknown>) => {
    setError("");
    busyRef.current = true;
    void api<{ state?: TableState; host?: boolean; error?: string }>("/api/play", {
      ...payload,
      inviteToken: session.inviteToken,
      playerToken: session.playerToken,
      hostToken: session.hostToken,
    })
      .then(applyPlay)
      .catch((err: Error) => setError(err.message))
      .finally(() => {
        busyRef.current = false;
      });
  };

  if (!state || !state.you) return <main className="shell">Taking your seat…</main>;
  if (state.phase === "ended" && state.settlement) return <SettleUp state={state} />;

  const you = state.you;
  const acting = state.players.find((player) => player.id === state.toActId);
  const seconds = state.actionDeadline ? Math.max(0, Math.ceil((state.actionDeadline - now) / 1000)) : null;
  const nextIn = state.nextHandAt ? Math.max(0, Math.ceil((state.nextHandAt - now) / 1000)) : null;
  const revealed = state.phase !== "hand" && Boolean(state.result?.shown.some((item) => item.playerId === you.id));

  return (
    <main className="table-page">
      <header className="topbar">
        <div>
          <strong>{state.name}</strong>
          <span>
            {state.code} · {money(state.buyInCents)} · {chipMoney(state.smallBlind, state.chipsPerDollar)}/{chipMoney(state.bigBlind, state.chipsPerDollar)}
          </span>
        </div>
        <button
          className="ghost"
          onClick={() => {
            navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true)).catch(() => undefined);
          }}
        >
          {copied ? "Copied" : "Copy invite"}
        </button>
      </header>
      <p className="invite-line">
        <span className="code-pill">{state.code}</span>
        <span className="invite-url">{window.location.href}</span>
      </p>

      <div className="table-rail">
      <section className="felt" aria-label="Poker table">
        {Array.from({ length: 6 }, (_, seat) => {
          const player = state.players.find((item) => item.seat === seat && !item.removed);
          const relative = (seat - you.seat + 6) % 6;
          return (
            <div key={seat} className={`seat spot-${relative} ${player?.id === state.toActId ? "acting" : ""} ${player?.folded ? "folded" : ""}`}>
              <SeatDrink kind={drinkForSeat(state.id, seat)} />
              {player ? (
                <>
                  <div className="seat-cards">
                    {player.id === you.id
                      ? null
                      : player.hole.map((card, index) => <PlayingCard key={index} card={card} faceDown={!card} />)}
                  </div>
                  <div className="plaque">
                    <span className="who">
                      {player.name}
                      {player.isHost ? " · host" : ""}
                      {state.buttonSeat === player.seat ? " · D" : ""}
                    </span>
                    <span>{chipMoney(player.chips, state.chipsPerDollar)}</span>
                    <span className="meta">
                      {player.sittingOut ? "Sitting out" : player.folded && player.inHand ? "Folded" : player.allIn ? "All-in" : player.connected ? "" : "Away"}
                      {player.streetBet > 0 ? ` · bet ${chipMoney(player.streetBet, state.chipsPerDollar)}` : ""}
                      {player.handName ? ` · ${player.handName}` : ""}
                    </span>
                  </div>
                  {host && !player.isHost && state.phase !== "hand" && (
                    <button className="tiny" onClick={() => send({ type: "host", command: "remove", playerId: player.id })}>
                      Remove
                    </button>
                  )}
                </>
              ) : (
                <div className="plaque empty">Open seat</div>
              )}
            </div>
          );
        })}

        <div className="middle">
          <p className="pot">Pot {chipMoney(state.pot, state.chipsPerDollar)}</p>
          <div className="board">
            {state.community.map((card, index) => (
              <PlayingCard key={index} card={card} />
            ))}
          </div>
          <p className="status">
            {state.phase === "lobby" && "Waiting for the host to start"}
            {state.phase === "hand" && acting && `${acting.name} to act${seconds !== null ? ` · ${seconds}s` : ""}`}
            {state.phase === "between" && state.paused && "Paused"}
            {state.phase === "between" && !state.paused && nextIn !== null && `Next hand in ${nextIn}s`}
            {state.phase === "between" && !state.paused && nextIn === null && "Waiting for players"}
          </p>
          {state.result && state.phase === "between" && (
            <p className="result">
              {state.result.pots
                .flatMap((pot) => pot.winners.map((winner) => `${winner.name} wins ${chipMoney(winner.amount, state.chipsPerDollar)}${winner.handName ? ` with ${winner.handName}` : ""}`))
                .join(" · ")}
            </p>
          )}
        </div>
      </section>
      </div>

      <HoleCards cards={you.hole} revealed={revealed} />

      {state.legal && (
        <div className="actions">
          <button onClick={() => send({ type: "action", action: { type: "fold" } })}>Fold</button>
          {state.legal.check ? (
            <button className="primary" onClick={() => send({ type: "action", action: { type: "check" } })}>
              Check
            </button>
          ) : (
            <button className="primary" onClick={() => send({ type: "action", action: { type: "call" } })}>
              Call {chipMoney(state.legal.callAmount, state.chipsPerDollar)}
            </button>
          )}
          {state.legal.canRaise && (
            <div className="raise">
              <input
                type="range"
                min={state.legal.minTo}
                max={state.legal.maxTo}
                value={Math.min(state.legal.maxTo, Math.max(state.legal.minTo, raiseTo))}
                onChange={(event) => setRaiseTo(Number(event.target.value))}
              />
              <button onClick={() => send({ type: "action", action: { type: "raise", to: raiseTo } })}>
                {state.legal.label === "bet" ? "Bet" : "Raise"} {chipMoney(raiseTo, state.chipsPerDollar)}
              </button>
            </div>
          )}
          <button onClick={() => send({ type: "action", action: { type: "allin" } })}>All-in</button>
        </div>
      )}

      <section className="dock">
        {error && <p className="error">{error}</p>}
        <p>
          You have {chipMoney(you.chips, state.chipsPerDollar)}
          {state.legal && !state.legal.check ? ` · ${chipMoney(state.legal.callAmount, state.chipsPerDollar)} to call` : ""}
        </p>
        {state.phase !== "hand" && (
          <div className="row">
            <button onClick={() => send({ type: "rebuy" })}>Rebuy {money(state.buyInCents)}</button>
            <button onClick={() => send({ type: "sitOut", sittingOut: !you.sittingOut })}>{you.sittingOut ? "Sit in" : "Sit out"}</button>
          </div>
        )}
        {host && <HostTools state={state} send={send} />}
        <details>
          <summary>Buy-in ledger</summary>
          <ul className="ledger">
            {state.ledger.map((entry) => (
              <li key={entry.id}>
                {entry.name} · {entry.kind === "buyin" ? "Buy-in" : "Rebuy"} · {money(entry.dollarsCents)}
              </li>
            ))}
          </ul>
        </details>
        <details>
          <summary>Table log</summary>
          <ol className="ledger">
            {state.log.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ol>
        </details>
      </section>
    </main>
  );
}

function HostTools({ state, send }: { state: TableState; send: (payload: Record<string, unknown>) => void }) {
  const [smallBlind, setSmallBlind] = useState(chipsToDollarInput(state.smallBlind, state.chipsPerDollar));
  const [bigBlind, setBigBlind] = useState(chipsToDollarInput(state.bigBlind, state.chipsPerDollar));
  const [stack, setStack] = useState(chipsToDollarInput(state.startingStack, state.chipsPerDollar));
  const seated = state.players.filter((player) => !player.removed && !player.sittingOut && player.chips > 0).length;

  return (
    <div className="host">
      <p className="eyebrow">Host</p>
      <div className="row">
        {state.phase === "lobby" && (
          <button className="primary" disabled={seated < 2} onClick={() => send({ type: "host", command: "start" })}>
            {seated < 2 ? "Need 2 players" : "Start game"}
          </button>
        )}
        {state.phase !== "lobby" && !state.paused && (
          <button onClick={() => send({ type: "host", command: "pause" })}>Pause</button>
        )}
        {state.paused && <button onClick={() => send({ type: "host", command: "resume" })}>Resume</button>}
        {state.phase !== "hand" && (
          <button className="danger" onClick={() => send({ type: "host", command: "end" })}>
            End session
          </button>
        )}
      </div>
      {state.phase === "lobby" && (
        <div className="grid-2">
          <label>
            Starting stack (dollars)
            <input inputMode="decimal" value={stack} onChange={(event) => setStack(event.target.value)} />
          </label>
          <label>
            Small blind (dollars)
            <input inputMode="decimal" value={smallBlind} onChange={(event) => setSmallBlind(event.target.value)} />
          </label>
          <label>
            Big blind (dollars)
            <input inputMode="decimal" value={bigBlind} onChange={(event) => setBigBlind(event.target.value)} />
          </label>
          <button
            onClick={() =>
              send({
                type: "host",
                command: "settings",
                chipsPerDollar: state.chipsPerDollar,
                startingStack: dollarsToChips(Number(stack), state.chipsPerDollar),
                smallBlind: dollarsToChips(Number(smallBlind), state.chipsPerDollar),
                bigBlind: dollarsToChips(Number(bigBlind), state.chipsPerDollar),
              })
            }
          >
            Save stack and blinds
          </button>
        </div>
      )}
      {state.phase === "between" && (
        <div className="row">
          <label>
            Small blind (dollars)
            <input inputMode="decimal" value={smallBlind} onChange={(event) => setSmallBlind(event.target.value)} />
          </label>
          <label>
            Big blind (dollars)
            <input inputMode="decimal" value={bigBlind} onChange={(event) => setBigBlind(event.target.value)} />
          </label>
          <button
            onClick={() =>
              send({
                type: "host",
                command: "blinds",
                smallBlind: dollarsToChips(Number(smallBlind), state.chipsPerDollar),
                bigBlind: dollarsToChips(Number(bigBlind), state.chipsPerDollar),
              })
            }
          >
            Update blinds
          </button>
        </div>
      )}
    </div>
  );
}

function SettleUp({ state }: { state: TableState }) {
  const settlement = state.settlement!;
  const linkDead = useMemo(() => state.closed, [state.closed]);
  return (
    <main className="shell settle">
      <header className="brand">
        <p className="eyebrow">Session over</p>
        <h1>{state.name}</h1>
        <p>Settle outside the app. These are the Venmo amounts. Suits does not send money or hold a balance.</p>
      </header>
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th>Buy-ins</th>
              <th>In</th>
              <th>Stack</th>
              <th>Cash</th>
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            {settlement.rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.buyInCount}</td>
                <td>{money(row.dollarsInCents)}</td>
                <td>{chipMoney(row.chips, state.chipsPerDollar)}</td>
                <td>{money(row.cashCents)}</td>
                <td>{signedMoney(row.netCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2>Venmo amounts</h2>
        {settlement.payments.length === 0 ? (
          <p>Nobody owes anything.</p>
        ) : (
          <ul className="payments">
            {settlement.payments.map((payment, index) => (
              <li key={index}>
                {payment.fromName} pays {payment.toName} · Venmo {money(payment.cents)}
              </li>
            ))}
          </ul>
        )}
        {linkDead && <p className="hint">The invite link and table code are closed.</p>}
      </div>
    </main>
  );
}
