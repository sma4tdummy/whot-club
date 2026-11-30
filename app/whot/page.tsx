"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, BookOpen, Bot, Layers, Play, Users } from "lucide-react";
import WhotCard from "@/components/cards/WhotCard";
import { CardShape } from "@/types/game";
import {
  GameRoom,
  getGameRoom,
  getMySeatIndex,
  getOrCreatePlayerId,
  subscribeToRoom,
  updateRoomGameState,
} from "@/lib/roomstore";
import {
  canPlayCard,
  chooseWhotShape,
  drawWhotMarket,
  initWhotGame,
  playWhotCard,
  WhotGameParticipantInput,
  WhotGameState,
  WhotHouseRules,
} from "@/lib/whotEngine";

const REGULAR_SHAPES: Exclude<CardShape, "whot">[] = [
  "circle",
  "triangle",
  "cross",
  "square",
  "star",
];

function isActiveWhotState(raw: unknown): raw is WhotGameState {
  return Boolean(
    raw &&
      typeof raw === "object" &&
      Array.isArray((raw as WhotGameState).players) &&
      Array.isArray((raw as WhotGameState).discardPile)
  );
}

function mergeRoomParticipantsIntoWhot(
  state: WhotGameState,
  room: GameRoom
): WhotGameState {
  if (!room.participants || room.participants.length === 0) return state;

  const updatedPlayers = [...state.players];
  let changed = false;

  room.participants.forEach((part, pIdx) => {
    const desiredSeat =
      typeof part.seatIndex === "number" ? part.seatIndex : pIdx;

    const existingByIdIdx = updatedPlayers.findIndex((pl) => pl.id === part.id);
    if (existingByIdIdx !== -1) {
      const current = updatedPlayers[existingByIdIdx];
      if (
        current.name !== part.name ||
        current.seatIndex !== desiredSeat ||
        !current.isHuman
      ) {
        updatedPlayers[existingByIdIdx] = {
          ...current,
          name: part.name,
          seatIndex: desiredSeat,
          isHuman: true,
        };
        changed = true;
      }
      return;
    }

    let targetIdx = updatedPlayers.findIndex(
      (pl) => !pl.isHuman && pl.seatIndex === desiredSeat
    );
    if (targetIdx === -1) {
      targetIdx = updatedPlayers.findIndex((pl) => !pl.isHuman);
    }

    if (targetIdx !== -1) {
      updatedPlayers[targetIdx] = {
        ...updatedPlayers[targetIdx],
        id: part.id,
        name: part.name,
        seatIndex: desiredSeat,
        isHuman: true,
      };
      changed = true;
    }
  });

  if (!changed) return state;

  return {
    ...state,
    players: updatedPlayers,
    statusMessage: `${
      room.participants[room.participants.length - 1]?.name ?? "A player"
    } joined the table.`,
  };
}

function WhotGameContent() {
  const searchParams = useSearchParams();
  const roomCode = searchParams.get("room")?.trim().toUpperCase() || null;

  const [myPlayerId, setMyPlayerId] = useState<string>("player-local");
  const [room, setRoom] = useState<GameRoom | null>(null);
  const [loadingRoom, setLoadingRoom] = useState<boolean>(Boolean(roomCode));
  const [fillEmptySeatsWithBots, setFillEmptySeatsWithBots] =
    useState<boolean>(false);

  const [rules, setRules] = useState<WhotHouseRules>({
    startingHandSize: 6,
    holdOn: true,
    pickTwo: true,
    pickThree: true,
    suspension: true,
    generalMarket: true,
  });

  const [game, setGame] = useState<WhotGameState | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const skipNextSyncRef = useRef(false);

  useEffect(() => {
    setMyPlayerId(getOrCreatePlayerId());
  }, []);

  // Load room & restore any in-progress gameState, plus subscribe to live updates
  useEffect(() => {
    if (!roomCode) {
      setLoadingRoom(false);
      return;
    }

    let active = true;
    setLoadingRoom(true);

    getGameRoom(roomCode)
      .then((found) => {
        if (!active) return;
        if (found) {
          setRoom(found);
          if (isActiveWhotState(found.gameState)) {
            skipNextSyncRef.current = true;
            setGame(mergeRoomParticipantsIntoWhot(found.gameState, found));
          }
        }
      })
      .finally(() => {
        if (active) setLoadingRoom(false);
      });

    const unsubscribe = subscribeToRoom(roomCode, (updated) => {
      if (!active) return;
      setRoom(updated);
      if (isActiveWhotState(updated.gameState)) {
        skipNextSyncRef.current = true;
        setGame(mergeRoomParticipantsIntoWhot(updated.gameState, updated));
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [roomCode]);

  // Push local game state changes to Supabase room
  useEffect(() => {
    if (!roomCode || !game) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }
    void updateRoomGameState(roomCode, game);
  }, [game, roomCode]);

  const mySeatIndex = useMemo(() => {
    if (!room) return 0;
    return getMySeatIndex(room, myPlayerId);
  }, [room, myPlayerId]);

  const humanCount = room?.participants.length ?? 0;
  const canStartMultiplayer =
    !roomCode || humanCount >= 2 || fillEmptySeatsWithBots;

  const startGame = () => {
    const humanParticipants: WhotGameParticipantInput[] =
      room && room.participants.length > 0
        ? room.participants.map((p, idx) => ({
            id: p.id,
            name: p.name,
            seatIndex: typeof p.seatIndex === "number" ? p.seatIndex : idx,
          }))
        : [{ id: myPlayerId, name: "You", seatIndex: 0 }];

    const maxSeats = room?.maxPlayers ?? 4;
    const shouldAddBots = !roomCode || fillEmptySeatsWithBots;
    const targetCount = shouldAddBots
      ? Math.max(humanParticipants.length, Math.min(maxSeats, 4))
      : humanParticipants.length;

    const botPool = [
      "Amara (Bot)",
      "Tunde (Bot)",
      "Zainab (Bot)",
      "Kemi (Bot)",
      "Tobi (Bot)",
    ];

    const seats: (WhotGameParticipantInput & { isBot?: boolean })[] =
      humanParticipants.map((hp) => ({ ...hp, isBot: false }));

    let botIdx = 0;
    while (seats.length < targetCount) {
      const candidate = botPool[botIdx % botPool.length];
      botIdx++;
      if (!seats.some((s) => s.name === candidate)) {
        seats.push({
          id: `bot-${seats.length}`,
          name: candidate,
          seatIndex: seats.length,
          isBot: true,
        });
      }
    }

    const fresh = initWhotGame(seats, rules);
    fresh.players = fresh.players.map((player, idx) => ({
      ...player,
      isHuman: !seats[idx]?.isBot,
    }));

    skipNextSyncRef.current = true;
    setGame(fresh);
    if (roomCode) {
      void updateRoomGameState(roomCode, fresh);
    }
  };

  // Simulated opponent turn logic for bot seats only (owned by seat 0 / host)
  useEffect(() => {
    if (!game || game.winner || game.awaitingShapeChoice) return;
    if (mySeatIndex !== 0) return;

    const activePlayer = game.players[game.currentPlayerIndex];
    if (!activePlayer || activePlayer.isHuman) return;

    const timer = setTimeout(() => {
      const playable = activePlayer.hand.filter((c) => canPlayCard(c, game));

      if (playable.length > 0) {
        const chosenCard =
          playable.find((c) => c.shape !== "whot") || playable[0];

        if (chosenCard.shape === "whot") {
          const shapeCounts: Record<Exclude<CardShape, "whot">, number> = {
            circle: 0,
            triangle: 0,
            cross: 0,
            square: 0,
            star: 0,
          };
          activePlayer.hand.forEach((c) => {
            if (c.shape !== "whot" && c.id !== chosenCard.id) {
              shapeCounts[c.shape]++;
            }
          });
          const bestShape = (
            Object.keys(shapeCounts) as Exclude<CardShape, "whot">[]
          ).sort((a, b) => shapeCounts[b] - shapeCounts[a])[0];

          setGame((prev) =>
            prev
              ? playWhotCard(prev, activePlayer.id, chosenCard.id, bestShape)
              : prev
          );
        } else {
          setGame((prev) =>
            prev ? playWhotCard(prev, activePlayer.id, chosenCard.id) : prev
          );
        }
      } else {
        setGame((prev) =>
          prev ? drawWhotMarket(prev, activePlayer.id) : prev
        );
      }
    }, 950);

    return () => clearTimeout(timer);
  }, [game, mySeatIndex]);

  if (loadingRoom) {
    return (
      <main className="flex min-h-screen items-center justify-center font-bold">
        Loading room #{roomCode}...
      </main>
    );
  }

  // Pre-match lobby & house rules setup
  if (!game) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-bold text-[#1A1418] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> WHOT CLUB
          </Link>
          <span className="rounded-full border border-[#1A1418] bg-[#F4C2C9] px-3 py-1 text-xs font-bold uppercase">
            {room ? `Room #${room.code}` : "Solo Table"}
          </span>
        </div>

        <section className="rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 sm:p-8 wc-card-shadow">
          <h1 className="font-editorial text-4xl font-black text-[#C81D3B]">
            WHOT
          </h1>

          {/* Live Seated Players List */}
          {room && (
            <div className="mt-4 rounded-2xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4">
              <div className="flex items-center justify-between text-xs font-black uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4" /> Real Players in Room (
                  {room.participants.length}/{room.maxPlayers})
                </span>
                <span className="font-code">#{room.code}</span>
              </div>

              <div className="mt-2.5 space-y-1.5">
                {room.participants.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-[#1A1418] bg-[#FBF7F0] px-3.5 py-2 text-sm font-bold"
                  >
                    <span>
                      {p.name}{" "}
                      {p.id === myPlayerId && (
                        <span className="text-xs font-semibold text-[#1E40AF]">
                          (You)
                        </span>
                      )}
                    </span>
                    <span className="rounded-full bg-[#F6D860] px-2.5 py-0.5 text-[11px] font-black uppercase">
                      Seat {(p.seatIndex ?? idx) + 1}
                      {p.isHost ? " · Host" : ""}
                    </span>
                  </div>
                ))}
              </div>

              {room.participants.length < 2 && (
                <p className="mt-2.5 text-xs font-semibold text-[#1A1418]/75">
                  Waiting for another player to join with code{" "}
                  <strong className="font-code">{room.code}</strong>, or toggle
                  bots below if you want to practice solo.
                </p>
              )}
            </div>
          )}

          {/* Optional Bots Toggle for Room Play */}
          {room && (
            <div className="mt-5">
              <button
                type="button"
                onClick={() => setFillEmptySeatsWithBots((prev) => !prev)}
                className={`flex w-full items-center justify-between rounded-xl border-2 border-[#1A1418] px-4 py-3 text-left text-sm font-bold transition-colors ${
                  fillEmptySeatsWithBots
                    ? "bg-[#F6D860] text-[#1A1418]"
                    : "bg-[#F3ECE0] text-[#1A1418]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Bot className="h-4 w-4" /> Fill Remaining Seats With Bots
                </span>
                <span className="font-code text-xs uppercase">
                  {fillEmptySeatsWithBots ? "ON" : "OFF (REAL PLAYERS ONLY)"}
                </span>
              </button>
            </div>
          )}

          {/* Starting hand size */}
          <div className="mt-6">
            <label className="block text-sm font-bold uppercase tracking-wider text-[#1A1418]">
              Starting Hand Size
            </label>
            <div className="mt-2 flex gap-3">
              {[4, 5, 6, 7].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setRules({ ...rules, startingHandSize: num })}
                  className={`wc-btn rounded-xl px-4 py-2 font-editorial text-lg font-bold ${
                    rules.startingHandSize === num
                      ? "bg-[#F6D860] text-[#1A1418]"
                      : "bg-[#FBF7F0] text-[#1A1418]"
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          {/* House rules toggles */}
          <div className="mt-6">
            <span className="block text-sm font-bold uppercase tracking-wider text-[#1A1418]">
              House Rules
            </span>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                { key: "holdOn", label: "1 — Hold On" },
                { key: "pickTwo", label: "2 — Pick Two (Stacks with 2)" },
                { key: "pickThree", label: "5 — Pick Three (Stacks with 5)" },
                { key: "suspension", label: "8 — Suspension" },
                { key: "generalMarket", label: "14 — General Market" },
              ].map((item) => {
                const active = rules[item.key as keyof WhotHouseRules] as boolean;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      setRules({
                        ...rules,
                        [item.key]: !active,
                      })
                    }
                    className={`flex items-center justify-between rounded-xl border-2 border-[#1A1418] px-4 py-3 text-left text-sm font-bold transition-colors ${
                      active ? "bg-[#C8B6E2]" : "bg-[#F3ECE0] opacity-70"
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="font-code text-xs uppercase">
                      {active ? "ON" : "OFF"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={!canStartMultiplayer}
            onClick={startGame}
            className="wc-btn mt-8 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#C81D3B] py-4 font-editorial text-2xl font-bold text-[#FBF7F0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-5 w-5" />
            {room && humanCount < 2 && !fillEmptySeatsWithBots
              ? "Waiting for 2+ Players..."
              : "Start WHOT"}
          </button>
        </section>
      </main>
    );
  }

  const myPlayerIndex = (() => {
    const byId = game.players.findIndex((p) => p.id === myPlayerId);
    if (byId !== -1) return byId;
    const bySeat = game.players.findIndex((p) => p.seatIndex === mySeatIndex);
    return bySeat !== -1 ? bySeat : 0;
  })();

  const humanPlayer = game.players[myPlayerIndex] ?? game.players[0];
  const opponents = game.players.filter((_, idx) => idx !== myPlayerIndex);

  const isHumanTurn =
    !game.winner &&
    !game.awaitingShapeChoice &&
    game.currentPlayerIndex === myPlayerIndex &&
    humanPlayer.isHuman;

  const topCard = game.discardPile[game.discardPile.length - 1];

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-between px-4 py-4 sm:px-6 sm:py-6">
      {/* Top Bar: Home, Room Badge & Rules */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1A1418] pb-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#F6D860] px-3 py-1.5 text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4" /> WHOT CLUB
          </Link>
          <h1 className="font-editorial text-2xl font-black text-[#C81D3B]">
            WHOT
          </h1>
          {room && (
            <span className="font-code rounded-full border border-[#1A1418] bg-[#F4C2C9] px-2.5 py-0.5 text-xs font-black">
              #{room.code}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowRulesModal(true)}
          className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#FBF7F0] px-3 py-1.5 text-sm font-bold"
        >
          <BookOpen className="h-4 w-4" /> Rules
        </button>
      </header>

      {/* Opponents Row */}
      <section className="my-3 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
        {opponents.map((opp) => {
          const oppActualIndex = game.players.findIndex((p) => p.id === opp.id);
          const isTurn =
            game.currentPlayerIndex === oppActualIndex && !game.winner;
          return (
            <div
              key={opp.id}
              className={`flex items-center justify-between rounded-2xl border-2 border-[#1A1418] px-4 py-3 ${
                isTurn ? "bg-[#F6D860] wc-card-shadow" : "bg-[#F3ECE0]"
              }`}
            >
              <div>
                <p className="text-sm font-bold">{opp.name}</p>
                <p className="text-xs text-[#1A1418]/70">
                  {isTurn ? "Playing..." : opp.isHuman ? "Player" : "Bot"}
                </p>
              </div>
              <div className="flex items-center gap-1.5 rounded-xl border border-[#1A1418] bg-[#5A142A] px-3 py-1.5 text-[#FBF7F0]">
                <Layers className="h-3.5 w-3.5 text-[#F6D860]" />
                <span className="font-editorial text-base font-black">
                  {opp.hand.length}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Center Table: Market + Discard + Active Shape */}
      <section className="my-auto flex flex-col items-center justify-center py-2">
        <div className="mb-4 max-w-lg rounded-2xl border-2 border-[#1A1418] bg-[#FBF7F0] px-4 py-2 text-center text-sm font-bold wc-card-shadow">
          {game.statusMessage}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-10">
          {/* Market Draw Pile */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              disabled={!isHumanTurn}
              onClick={() => setGame(drawWhotMarket(game, humanPlayer.id))}
              className={`rounded-2xl transition-transform ${
                isHumanTurn ? "cursor-pointer hover:scale-105" : "cursor-default"
              }`}
            >
              <WhotCard faceDown size="md" />
            </button>
            <span className="mt-2 rounded-full border border-[#1A1418] bg-[#F3ECE0] px-3 py-0.5 text-xs font-bold">
              {game.pendingPenalty.count > 0
                ? `Draw ${game.pendingPenalty.count}`
                : `Market (${game.market.length})`}
            </span>
          </div>

          {/* Discard Pile */}
          <div className="flex flex-col items-center">
            <WhotCard card={topCard} size="md" disabled />
            <span className="mt-2 rounded-full border border-[#1A1418] bg-[#C8B6E2] px-3 py-0.5 text-xs font-bold uppercase">
              Shape: {game.activeShape}
            </span>
          </div>
        </div>

        {game.pendingPenalty.count > 0 && (
          <div className="mt-4 rounded-xl border-2 border-[#1A1418] bg-[#C81D3B] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-[#FBF7F0]">
            Active Stack: +{game.pendingPenalty.count} (
            {game.pendingPenalty.type === "pickTwo"
              ? "Play 2 or Draw"
              : "Play 5 or Draw"}
            )
          </div>
        )}
      </section>

      {/* Human Player Hand */}
      <section className="mt-3 rounded-3xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4 wc-card-shadow">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-bold">
            {humanPlayer.name}&apos;s Hand ({humanPlayer.hand.length})
          </span>
          {isHumanTurn && (
            <span className="rounded-full bg-[#1E40AF] px-3 py-0.5 text-xs font-bold text-[#FBF7F0]">
              Your Turn
            </span>
          )}
        </div>

        <div className="flex items-end gap-2.5 overflow-x-auto pb-2 pt-3">
          {humanPlayer.hand.map((card) => {
            const playable = isHumanTurn && canPlayCard(card, game);
            return (
              <div key={card.id} className={playable ? "" : "opacity-70"}>
                <WhotCard
                  card={card}
                  size="md"
                  disabled={!playable}
                  onClick={() =>
                    setGame(playWhotCard(game, humanPlayer.id, card.id))
                  }
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* WHOT 20 Shape Picker Modal */}
      {game.awaitingShapeChoice && game.currentPlayerIndex === myPlayerIndex && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/60 p-4">
          <div className="w-full max-w-sm rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 text-center wc-card-shadow">
            <h2 className="font-editorial text-2xl font-black text-[#5A142A]">
              Choose Next Shape
            </h2>
            <div className="mt-5 grid grid-cols-2 gap-3">
              {REGULAR_SHAPES.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  onClick={() => setGame(chooseWhotShape(game, shape))}
                  className="wc-btn rounded-xl bg-[#F6D860] py-3 font-bold uppercase text-[#1A1418]"
                >
                  {shape}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* House Rules Modal */}
      {showRulesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/60 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 wc-card-shadow">
            <h2 className="font-editorial text-2xl font-black">WHOT Rules</h2>
            <ul className="mt-4 space-y-2 text-sm">
              <li>• Match the top card by shape or number, or play WHOT 20.</li>
              <li>• <strong>1 (Hold On):</strong> Play again immediately.</li>
              <li>• <strong>2 (Pick Two):</strong> Stacks <strong>only</strong> with another 2.</li>
              <li>• <strong>5 (Pick Three):</strong> Stacks <strong>only</strong> with another 5.</li>
              <li>• Pick Two and Pick Three never cancel or stack together.</li>
              <li>• <strong>8 (Suspension):</strong> Skips the next player.</li>
              <li>• <strong>14 (General Market):</strong> Everyone else draws 1 card.</li>
            </ul>
            <button
              type="button"
              onClick={() => setShowRulesModal(false)}
              className="wc-btn mt-6 w-full rounded-xl bg-[#1A1418] py-3 font-bold text-[#FBF7F0]"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Winner Modal */}
      {game.winner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/65 p-4">
          <div className="w-full max-w-sm rounded-3xl border-2 border-[#1A1418] bg-[#F6D860] p-8 text-center wc-card-shadow">
            <h2 className="font-editorial text-4xl font-black text-[#1A1418]">
              {game.winner.name} Wins
            </h2>
            <Link
              href="/"
              className="wc-btn mt-6 inline-block w-full rounded-2xl bg-[#C81D3B] py-3.5 font-bold text-[#FBF7F0]"
            >
              Return to WHOT CLUB
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}

export default function WhotPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center font-bold">
          Loading WHOT table...
        </main>
      }
    >
      <WhotGameContent />
    </Suspense>
  );
}