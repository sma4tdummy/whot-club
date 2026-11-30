"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Eye,
  KeyRound,
  Layers,
  MessageSquarePlus,
  Play,
  RotateCcw,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import WhotCard from "@/components/cards/WhotCard";
import {
  GameRoom,
  getGameRoom,
  getMySeatIndex,
  getOrCreatePlayerId,
  subscribeToRoom,
  updateRoomGameState,
} from "@/lib/roomstore";
import {
  callJackpot,
  callSuspect,
  canCallJackpot,
  clearPrivateSuspectReveal,
  getJackpotLettersDisplay,
  initJackpotGame,
  JackpotGameState,
  JackpotParticipantInput,
  passCardClockwise,
  postCodeToPublicFeed,
} from "@/lib/jackpotEngine";

function normalizeEvenCount(n: number): 4 | 6 | 8 | 10 {
  if (n <= 4) return 4;
  if (n <= 6) return 6;
  if (n <= 8) return 8;
  return 10;
}

function mergeRoomParticipantsIntoGame(
  state: JackpotGameState,
  room: GameRoom
): JackpotGameState {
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
    } else if (updatedPlayers.length < room.maxPlayers) {
      const teamIndex = desiredSeat % Math.max(1, state.teams.length);
      updatedPlayers.push({
        id: part.id,
        seatIndex: desiredSeat,
        name: part.name,
        teamId: state.teams[teamIndex]?.id ?? state.teams[0].id,
        isHuman: true,
        hand: [],
        suspectLeft: 3,
      });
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

function JackpotGameContent() {
  const searchParams = useSearchParams();
  const roomCode = searchParams.get("room")?.trim().toUpperCase() || null;

  const [myPlayerId, setMyPlayerId] = useState<string>("player-local");
  const [room, setRoom] = useState<GameRoom | null>(null);
  const [loadingRoom, setLoadingRoom] = useState<boolean>(Boolean(roomCode));
  const [fillEmptySeatsWithBots, setFillEmptySeatsWithBots] =
    useState<boolean>(false);

  const [playerCount, setPlayerCount] = useState<4 | 6 | 8 | 10>(4);
  const [game, setGame] = useState<JackpotGameState | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [peekTwoCards, setPeekTwoCards] = useState(false);

  const [codeInput, setCodeInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [feedError, setFeedError] = useState("");
  const [suspectTargetId, setSuspectTargetId] = useState("");
  const skipNextSyncRef = useRef(false);

  useEffect(() => {
    setMyPlayerId(getOrCreatePlayerId());
  }, []);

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
          setPlayerCount(normalizeEvenCount(found.maxPlayers));
          if (found.gameState && typeof found.gameState === "object") {
            const merged = mergeRoomParticipantsIntoGame(
              found.gameState as JackpotGameState,
              found
            );
            skipNextSyncRef.current = true;
            setGame(merged);
          }
        }
      })
      .finally(() => {
        if (active) setLoadingRoom(false);
      });

    const unsubscribe = subscribeToRoom(roomCode, (updated) => {
      if (!active) return;
      setRoom(updated);
      if (updated.gameState && typeof updated.gameState === "object") {
        const merged = mergeRoomParticipantsIntoGame(
          updated.gameState as JackpotGameState,
          updated
        );
        skipNextSyncRef.current = true;
        setGame(merged);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [roomCode]);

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

  const buildFreshMatch = (count: 4 | 6 | 8 | 10): JackpotGameState => {
    const humanParticipants: JackpotParticipantInput[] =
      room && room.participants.length > 0
        ? room.participants.map((p, idx) => ({
            id: p.id,
            name: p.name,
            seatIndex: typeof p.seatIndex === "number" ? p.seatIndex : idx,
          }))
        : [{ id: myPlayerId, name: "You", seatIndex: 0 }];

    const shouldAddBots = !roomCode || fillEmptySeatsWithBots;
    const seats: (JackpotParticipantInput & { isBot?: boolean })[] =
      humanParticipants.map((hp) => ({ ...hp, isBot: false }));

    const botPool = [
      "Amara (Bot)",
      "Tunde (Bot)",
      "Zainab (Bot)",
      "Kemi (Bot)",
      "Tobi (Bot)",
      "Femi (Bot)",
      "Ngozi (Bot)",
      "Chidi (Bot)",
      "Dami (Bot)",
    ];

    let botIdx = 0;
    while (seats.length < count) {
      if (!shouldAddBots) {
        seats.push({
          id: `open-seat-${seats.length}`,
          name: `Seat ${seats.length + 1}`,
          seatIndex: seats.length,
          isBot: false,
        });
      } else {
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
    }

    const fresh = initJackpotGame(count, seats);
    fresh.players = fresh.players.map((player, idx) => ({
      ...player,
      isHuman: !seats[idx]?.isBot,
    }));
    return fresh;
  };

  const startGame = () => {
    const count = normalizeEvenCount(playerCount);
    const fresh = buildFreshMatch(count);

    skipNextSyncRef.current = true;
    setGame(fresh);
    setFeedError("");
    setSuspectTargetId("");
    setPeekTwoCards(false);
    if (roomCode) {
      void updateRoomGameState(roomCode, fresh);
    }
  };

  // Bot turn simulation ONLY for explicit bot seats (and only on host/seat 0)
  useEffect(() => {
    if (!game || game.finalWinnerTeamId) return;
    if (mySeatIndex !== 0) return;

    const active = game.players[game.currentTurnIndex];
    if (!active || active.isHuman || !active.name.endsWith("(Bot)")) return;

    const timer = setTimeout(() => {
      if (canCallJackpot(game, active.id)) {
        setGame((prev) => (prev ? callJackpot(prev, active.id) : prev));
        return;
      }
      if (active.hand.length > 0) {
        const cardToPass = active.hand[0];
        setGame((prev) =>
          prev ? passCardClockwise(prev, active.id, cardToPass.id) : prev
        );
      }
    }, 950);

    return () => clearTimeout(timer);
  }, [game, mySeatIndex]);

  if (loadingRoom) {
    return (
      <main className="flex min-h-screen items-center justify-center font-bold">
        Loading JACKPOT room #{roomCode}...
      </main>
    );
  }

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
          <span className="rounded-full border border-[#1A1418] bg-[#C8B6E2] px-3 py-1 text-xs font-bold uppercase">
            {room ? `Room #${room.code}` : "Team Card Mode"}
          </span>
        </div>

        <section className="rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 sm:p-8 wc-card-shadow">
          <h1 className="font-editorial text-4xl font-black text-[#1E40AF]">
            JACKPOT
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

          <div className="mt-6">
            <span className="block text-sm font-bold uppercase tracking-wider text-[#1A1418]">
              Players (Even Teams)
            </span>
            <div className="mt-2 flex flex-wrap gap-3">
              {([4, 6, 8, 10] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setPlayerCount(count)}
                  className={`wc-btn rounded-xl px-4 py-2 font-editorial text-lg font-bold ${
                    playerCount === count
                      ? "bg-[#F6D860] text-[#1A1418]"
                      : "bg-[#FBF7F0] text-[#1A1418]"
                  }`}
                >
                  {count} ({count / 2}v{count / 2})
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!canStartMultiplayer}
            onClick={startGame}
            className="wc-btn mt-8 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1E40AF] py-4 font-editorial text-2xl font-bold text-[#FBF7F0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-5 w-5" />
            {room && humanCount < 2 && !fillEmptySeatsWithBots
              ? "Waiting for 2+ Players..."
              : "Start JACKPOT"}
          </button>
        </section>
      </main>
    );
  }

  const human =
    game.players.find((p) => p.id === myPlayerId) ??
    game.players.find((p) => p.seatIndex === mySeatIndex) ??
    game.players[0];

  const isHumanTurn =
    !game.finalWinnerTeamId &&
    game.players[game.currentTurnIndex]?.id === human.id;
  const partners = game.players.filter(
    (p) => p.teamId === human.teamId && p.id !== human.id
  );
  const opponents = game.players.filter((p) => p.teamId !== human.teamId);
  const myTeam = game.teams.find((t) => t.id === human.teamId);
  const winnerTeam = game.finalWinnerTeamId
    ? game.teams.find((t) => t.id === game.finalWinnerTeamId)
    : null;
  const myPrivateReveal =
    game.privateReveal && game.privateReveal.viewerId === human.id
      ? game.privateReveal
      : null;

  const handlePublicDrop = (e: React.FormEvent) => {
    e.preventDefault();
    const res = postCodeToPublicFeed(game, human.id, codeInput, noteInput);
    if (res.error) {
      setFeedError(res.error);
      return;
    }
    setFeedError("");
    setCodeInput("");
    setNoteInput("");
    setGame(res.state);
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-4 py-4 sm:px-6 sm:py-6">
      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1A1418] pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/"
            className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#F6D860] px-3 py-1.5 text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4" /> WHOT CLUB
          </Link>
          <h1 className="font-editorial text-2xl font-black text-[#1E40AF]">
            JACKPOT
          </h1>
          <span className="font-code rounded-full border border-[#1A1418] bg-[#C8B6E2] px-2.5 py-0.5 text-xs font-bold">
            Goal: J-A-C-K-P-O-T
          </span>
          {room && (
            <span className="font-code rounded-full border border-[#1A1418] bg-[#F6D860] px-2.5 py-0.5 text-xs font-black">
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

      {/* Partner & Shared Team Secret Code Banner */}
      {myTeam && (
        <section className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#1A1418] bg-[#F6D860] px-4 py-2.5 wc-card-shadow">
          <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase">
            <KeyRound className="h-4 w-4 text-[#1A1418]" />
            <span>{myTeam.name} Shared Secret Code:</span>
            <span className="font-code rounded-lg border-2 border-[#1A1418] bg-[#FBF7F0] px-2.5 py-0.5 text-sm tracking-widest text-[#1A1418]">
              {myTeam.secretCode}
            </span>
          </div>
          <p className="text-xs font-bold text-[#1A1418]">
            Partner{partners.length === 1 ? "" : "s"}:{" "}
            <strong>
              {partners.length > 0
                ? partners.map((pt) => pt.name).join(", ")
                : "Awaiting teammate"}
            </strong>
          </p>
        </section>
      )}

      {/* Team J-A-C-K-P-O-T Progress */}
      <section className="my-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {game.teams.map((t) => {
          const isMine = t.id === human.teamId;
          return (
            <div
              key={t.id}
              className={`rounded-2xl border-2 border-[#1A1418] px-3.5 py-2.5 ${
                isMine ? "bg-[#F6D860] wc-card-shadow" : "bg-[#FBF7F0]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-black uppercase">{t.name}</span>
                <span className="font-code text-xs font-black">
                  {t.lettersEarned}/7
                </span>
              </div>
              <p className="font-editorial mt-1 text-base font-black tracking-wider text-[#1A1418]">
                {getJackpotLettersDisplay(t.lettersEarned)}
              </p>
              {isMine && (
                <p className="mt-0.5 text-[11px] font-bold text-[#1A1418]/75">
                  Shared Code: {t.secretCode}
                </p>
              )}
            </div>
          );
        })}
      </section>

      {/* Private Two-Card Suspect Reveal (Visible Only to Accuser) */}
      {myPrivateReveal && (
        <section className="my-2 rounded-2xl border-2 border-[#1A1418] bg-[#C8B6E2] p-4 wc-card-shadow">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-[#1A1418]">
                Private SUSPECT View (Only You Can See This)
              </span>
              <p className="mt-0.5 text-xs font-bold text-[#1A1418]">
                {myPrivateReveal.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGame(clearPrivateSuspectReveal(game))}
              className="wc-btn rounded-lg bg-[#FBF7F0] p-1.5 text-[#1A1418]"
              aria-label="Close private reveal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {myPrivateReveal.shownCards.map((card) => (
              <div key={card.id} className="flex flex-col items-center">
                <WhotCard card={card} size="sm" disabled />
                <span className="mt-1 rounded-full border border-[#1A1418] bg-[#FBF7F0] px-2 py-0.5 text-[10px] font-black uppercase">
                  {card.shape}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Table Seats */}
      <section className="my-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {game.players.map((p, idx) => {
          const isTurn =
            game.currentTurnIndex === idx && !game.finalWinnerTeamId;
          const isMe = p.id === human.id;
          const isTeammate = p.teamId === human.teamId && !isMe;
          return (
            <div
              key={p.id}
              className={`rounded-2xl border-2 border-[#1A1418] p-3 ${
                isTurn
                  ? "bg-[#F6D860] wc-card-shadow"
                  : isMe
                  ? "bg-[#FBF7F0]"
                  : isTeammate
                  ? "bg-[#C8B6E2]/50"
                  : "bg-[#F3ECE0]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-sm font-bold">
                  {p.name}{" "}
                  {isMe
                    ? "(You)"
                    : isTeammate
                    ? "(Partner)"
                    : !p.isHuman
                    ? "(Bot)"
                    : ""}
                </span>
                <span className="rounded-full border border-[#1A1418] bg-[#FBF7F0] px-2 py-0.5 text-[10px] font-black uppercase">
                  {p.teamId.replace("team-", "T")}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold">
                  <Layers className="h-3.5 w-3.5" /> {p.hand.length} cards
                </span>
                <span className="font-code text-[11px]">
                  Suspects: {p.suspectLeft}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Status + Actions + Public Code Feed */}
      <section className="my-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Call JACKPOT for Partner & Suspect Opponent */}
        <div className="flex flex-col justify-between rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-4 wc-card-shadow">
          <p className="rounded-xl border border-[#1A1418] bg-[#F3ECE0] px-3 py-2 text-xs font-bold">
            {game.statusMessage}
          </p>

          <button
            type="button"
            disabled={
              partners.length === 0 || Boolean(game.finalWinnerTeamId)
            }
            onClick={() => setGame(callJackpot(game, human.id))}
            className="wc-btn mt-3 w-full rounded-xl bg-[#F6D860] py-2.5 font-editorial text-xl font-black text-[#1A1418] disabled:opacity-50"
          >
            {canCallJackpot(game, human.id)
              ? "Call JACKPOT for Partner!"
              : "Call JACKPOT for Partner"}
          </button>

          <div className="mt-3 border-t border-[#1A1418]/20 pt-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase">
              <ShieldAlert className="h-3.5 w-3.5 text-[#C81D3B]" /> SUSPECT
              Opponent ({human.suspectLeft} left)
            </span>
            <div className="mt-1.5 flex gap-2">
              <select
                value={suspectTargetId}
                onChange={(e) => setSuspectTargetId(e.target.value)}
                className="w-full rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-2.5 py-1.5 text-xs font-bold"
              >
                <option value="">Target opponent...</option>
                {opponents.map((opp) => (
                  <option key={opp.id} value={opp.id}>
                    {opp.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!suspectTargetId || human.suspectLeft <= 0}
                onClick={() => {
                  if (!suspectTargetId) return;
                  setGame(callSuspect(game, human.id, suspectTargetId));
                  setSuspectTargetId("");
                }}
                className="wc-btn shrink-0 rounded-xl bg-[#C81D3B] px-3 py-1.5 text-xs font-black uppercase text-[#FBF7F0] disabled:opacity-50"
              >
                Suspect
              </button>
            </div>
          </div>
        </div>

        {/* Public 4-Digit Code Drop */}
        <div className="flex flex-col justify-between rounded-3xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4 wc-card-shadow">
          <div>
            <span className="inline-flex items-center gap-1 text-xs font-black uppercase">
              <MessageSquarePlus className="h-3.5 w-3.5" /> Public Code Drop
            </span>
            {myTeam && (
              <p className="mt-0.5 text-[11px] text-[#1A1418]/70">
                Your {myTeam.name} shared code is{" "}
                <strong>{myTeam.secretCode}</strong>
              </p>
            )}

            <form onSubmit={handlePublicDrop} className="mt-2 space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={4}
                  value={codeInput}
                  onChange={(e) =>
                    setCodeInput(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                  placeholder="4-digit code"
                  className="font-code w-28 rounded-xl border-2 border-[#1A1418] bg-[#FBF7F0] px-3 py-1.5 text-xs font-bold"
                />
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full rounded-xl border-2 border-[#1A1418] bg-[#FBF7F0] px-3 py-1.5 text-xs font-bold"
                />
              </div>

              {feedError && (
                <p className="text-[11px] font-bold text-[#C81D3B]">
                  {feedError}
                </p>
              )}

              <button
                type="submit"
                className="wc-btn w-full rounded-xl bg-[#1E40AF] py-2 text-xs font-black uppercase text-[#FBF7F0]"
              >
                Post to Public Feed
              </button>
            </form>
          </div>
        </div>

        {/* Live Public Feed */}
        <div className="flex flex-col rounded-3xl border-2 border-[#1A1418] bg-[#F4C2C9] p-4 wc-card-shadow">
          <span className="text-xs font-black uppercase">
            Table Feed ({game.publicFeed.length})
          </span>
          <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto pr-1">
            {game.publicFeed.length === 0 ? (
              <p className="text-xs text-[#1A1418]/70">
                No code drops yet.
              </p>
            ) : (
              game.publicFeed.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#1A1418] bg-[#FBF7F0] px-3 py-1.5 text-xs"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>
                      {item.senderName} ({item.senderTeamName})
                    </span>
                    <span className="font-code rounded bg-[#F6D860] px-1.5 py-0.5 text-[11px] font-black">
                      {item.code}
                    </span>
                  </div>
                  {item.note && (
                    <p className="mt-0.5 text-[11px] text-[#1A1418]/80">
                      {item.note}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Human Hand — Tap a Card to Pass Clockwise */}
      <section className="mt-2 rounded-3xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4 wc-card-shadow">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold">
              {human.name}&apos;s Hand ({human.hand.length}) •{" "}
              {isHumanTurn ? "Tap a card to pass clockwise" : "Wait for turn"}
            </span>
            {isHumanTurn && (
              <span className="rounded-full bg-[#1E40AF] px-3 py-0.5 text-xs font-bold text-[#FBF7F0]">
                Your Turn
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPeekTwoCards((prev) => !prev)}
            className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#C8B6E2] px-3 py-1.5 text-xs font-bold"
          >
            <Eye className="h-3.5 w-3.5" />
            {peekTwoCards ? "Show All Cards" : "Peek First 2 Cards"}
          </button>
        </div>

        <div className="flex items-end gap-2.5 overflow-x-auto pb-2 pt-3">
          {human.hand.map((card, idx) => {
            const hiddenByPeek = peekTwoCards && idx >= 2;
            return (
              <div key={card.id}>
                <WhotCard
                  card={card}
                  faceDown={hiddenByPeek}
                  size="md"
                  disabled={!isHumanTurn || hiddenByPeek}
                  onClick={() =>
                    setGame(passCardClockwise(game, human.id, card.id))
                  }
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Rules Modal */}
      {showRulesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/60 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 wc-card-shadow">
            <h2 className="font-editorial text-2xl font-black">
              JACKPOT Rules
            </h2>
            <ul className="mt-4 space-y-2 text-sm">
              <li>
                • <strong>Shapes Only:</strong> Matches use shapes only—no
                numbers.
              </li>
              <li>
                • <strong>Partner JACKPOT & J-A-C-K-P-O-T:</strong> Call
                JACKPOT for your partner when they have 4 matching shapes to
                advance <strong>J-A-C-K-P-O-T</strong> and refresh{" "}
                <strong>only your partner&apos;s</strong> cards. Calling early
                minuses a letter. First to <strong>T</strong> wins.
              </li>
              <li>
                • <strong>SUSPECT (Opponents Only):</strong> Suspect an
                opponent to privately view 2 cards of their shapes. If they
                cannot show two different shapes,{" "}
                <strong>only that player&apos;s</strong> cards refresh.
              </li>
              <li>
                • <strong>Public Code Drop:</strong> Post 4-digit codes and notes
                to the shared table feed.
              </li>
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

      {/* Final Winner Modal (First to T) */}
      {winnerTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/65 p-4">
          <div className="w-full max-w-sm rounded-3xl border-2 border-[#1A1418] bg-[#F6D860] p-8 text-center wc-card-shadow">
            <h2 className="font-editorial text-4xl font-black text-[#1A1418]">
              {winnerTeam.name} Wins!
            </h2>
            <p className="mt-1 font-code text-sm font-black uppercase">
              {getJackpotLettersDisplay(winnerTeam.lettersEarned)}
            </p>
            {game.winReason && (
              <p className="mt-2 text-xs font-bold text-[#1A1418]/85">
                {game.winReason}
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                const fresh = buildFreshMatch(normalizeEvenCount(playerCount));
                skipNextSyncRef.current = true;
                setGame(fresh);
                setPeekTwoCards(false);
                if (roomCode) {
                  void updateRoomGameState(roomCode, fresh);
                }
              }}
              className="wc-btn mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1E40AF] py-3.5 font-bold text-[#FBF7F0]"
            >
              <RotateCcw className="h-4 w-4" /> Play New Match
            </button>
            <Link
              href="/"
              className="mt-3 inline-block text-xs font-bold underline"
            >
              Return to WHOT CLUB
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}

export default function JackpotPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center font-bold">
          Loading JACKPOT table...
        </main>
      }
    >
      <JackpotGameContent />
    </Suspense>
  );
}