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
import { WhotCardData } from "@/types/game";
import {
  GameRoom,
  getGameRoom,
  getMySeatIndex,
  getOrCreatePlayerId,
  subscribeToRoom,
  updateRoomGameState,
} from "@/lib/roomstore";
import * as jackpotEngine from "@/lib/jackpotEngine";

interface JackpotTeamLike {
  id: string;
  name: string;
  shape?: string;
  secretCode: string;
  score?: number;
  lettersEarned: number;
}

interface JackpotPlayerLike {
  id: string;
  seatIndex: number;
  name: string;
  teamId: string;
  isHuman: boolean;
  hand: WhotCardData[];
  suspectLeft: number;
}

interface PublicCodeDropLike {
  id: string;
  senderName: string;
  senderTeamName: string;
  code: string;
  note?: string;
  timestamp: string;
}

interface PrivateSuspectRevealLike {
  id: string;
  viewerId: string;
  targetId: string;
  targetName: string;
  shownCards: WhotCardData[];
  hasTwoDifferentShapes?: boolean;
  refreshedTargetHand?: boolean;
  summary: string;
}

interface JackpotGameStateLike {
  teams: JackpotTeamLike[];
  players: JackpotPlayerLike[];
  currentTurnIndex: number;
  passingHolderId?: string;
  useSecretCode?: boolean;
  publicFeed: PublicCodeDropLike[];
  privateReveal: PrivateSuspectRevealLike | null;
  statusMessage: string;
  finalWinnerTeamId: string | null;
  winReason: string | null;
}

interface JackpotParticipantInputLike {
  id: string;
  name: string;
  seatIndex?: number;
}

const JACKPOT_LETTERS = ["J", "A", "C", "K", "P", "O", "T"] as const;

function fallbackLettersDisplay(lettersEarned: number): string {
  const engineFn = (
    jackpotEngine as {
      getJackpotLettersDisplay?: (n: number) => string;
    }
  ).getJackpotLettersDisplay;
  if (typeof engineFn === "function") {
    return engineFn(lettersEarned);
  }
  const clamped = Math.max(0, Math.min(JACKPOT_LETTERS.length, lettersEarned));
  return clamped === 0 ? "—" : JACKPOT_LETTERS.slice(0, clamped).join("-");
}

function fallbackCanCallJackpot(
  state: JackpotGameStateLike,
  callerId: string
): boolean {
  const engineFn = (
    jackpotEngine as {
      canCallJackpot?: (s: JackpotGameStateLike, id: string) => boolean;
    }
  ).canCallJackpot;
  if (typeof engineFn === "function") {
    return engineFn(state, callerId);
  }
  const caller = state.players.find((p) => p.id === callerId);
  if (!caller) return false;
  const partner = state.players.find(
    (p) => p.teamId === caller.teamId && p.id !== caller.id
  );
  if (!partner) return false;
  const counts = new Map<string, number>();
  for (const c of partner.hand) {
    if (c.shape !== "whot") {
      counts.set(c.shape, (counts.get(c.shape) ?? 0) + 1);
      if ((counts.get(c.shape) ?? 0) >= 4) return true;
    }
  }
  return false;
}

function fallbackInitJackpot(
  totalPlayers: 4 | 6 | 8 | 10,
  participants: JackpotParticipantInputLike[],
  options?: { useSecretCode?: boolean }
): JackpotGameStateLike {
  const engineFn = (
    jackpotEngine as {
      initJackpotGame?: (
        n: 4 | 6 | 8 | 10,
        p?: JackpotParticipantInputLike[],
        o?: { useSecretCode?: boolean }
      ) => JackpotGameStateLike;
    }
  ).initJackpotGame;
  if (typeof engineFn === "function") {
    return engineFn(totalPlayers, participants, options);
  }

  const teamCount = totalPlayers / 2;
  const shapes: WhotCardData["shape"][] = [
    "circle",
    "triangle",
    "cross",
    "square",
    "star",
  ];
  const teams: JackpotTeamLike[] = Array.from({ length: teamCount }, (_, i) => ({
    id: `team-${i + 1}`,
    name: `Team ${i + 1}`,
    shape: shapes[i % shapes.length],
    secretCode: String(Math.floor(1000 + Math.random() * 9000)),
    score: 0,
    lettersEarned: 0,
  }));

  const players: JackpotPlayerLike[] = Array.from(
    { length: totalPlayers },
    (_, seat) => {
      const p = participants[seat];
      const hand: WhotCardData[] = Array.from({ length: 4 }, (_, cIdx) => ({
        id: `jp-${seat}-${cIdx}`,
        shape: shapes[(seat + cIdx) % shapes.length],
        number: 0,
      }));
      return {
        id: p?.id || `jp-p-${seat + 1}`,
        seatIndex: typeof p?.seatIndex === "number" ? p.seatIndex : seat,
        name: p?.name || `Player ${seat + 1}`,
        teamId: teams[seat % teamCount].id,
        isHuman: true,
        hand,
        suspectLeft: 3,
      };
    }
  );

  return {
    teams,
    players,
    currentTurnIndex: 0,
    passingHolderId: players[0]?.id,
    useSecretCode: options?.useSecretCode ?? true,
    publicFeed: [],
    privateReveal: null,
    statusMessage: "JACKPOT started!",
    finalWinnerTeamId: null,
    winReason: null,
  };
}

function fallbackPassCard(
  state: JackpotGameStateLike,
  playerId: string,
  cardId: string
): JackpotGameStateLike {
  const engineFn = (
    jackpotEngine as {
      passCardClockwise?: (
        s: JackpotGameStateLike,
        pid: string,
        cid: string
      ) => JackpotGameStateLike;
    }
  ).passCardClockwise;
  if (typeof engineFn === "function") {
    return engineFn(state, playerId, cardId);
  }

  const senderIndex = state.players.findIndex((p) => p.id === playerId);
  if (senderIndex !== state.currentTurnIndex) return state;
  const sender = state.players[senderIndex];
  const card = sender.hand.find((c) => c.id === cardId);
  if (!card) return state;

  const receiverIndex = (senderIndex + 1) % state.players.length;
  const receiver = state.players[receiverIndex];

  const players = state.players.map((p, idx) => {
    if (idx === senderIndex) {
      return { ...p, hand: p.hand.filter((c) => c.id !== cardId) };
    }
    if (idx === receiverIndex) {
      return { ...p, hand: [...p.hand, card] };
    }
    return p;
  });

  return {
    ...state,
    players,
    currentTurnIndex: receiverIndex,
    passingHolderId: receiver.id,
    statusMessage: `${sender.name} passed clockwise to ${receiver.name}.`,
  };
}

function fallbackCallJackpot(
  state: JackpotGameStateLike,
  callerId: string
): JackpotGameStateLike {
  const engineFn = (
    jackpotEngine as {
      callJackpot?: (
        s: JackpotGameStateLike,
        cid: string
      ) => JackpotGameStateLike;
    }
  ).callJackpot;
  if (typeof engineFn === "function") {
    return engineFn(state, callerId);
  }
  return state;
}

function fallbackCallSuspect(
  state: JackpotGameStateLike,
  accuserId: string,
  targetPlayerId: string
): JackpotGameStateLike {
  const engineFn = (
    jackpotEngine as {
      callSuspect?: (
        s: JackpotGameStateLike,
        aid: string,
        tid: string
      ) => JackpotGameStateLike;
    }
  ).callSuspect;
  if (typeof engineFn === "function") {
    return engineFn(state, accuserId, targetPlayerId);
  }
  return state;
}

function fallbackClearReveal(
  state: JackpotGameStateLike
): JackpotGameStateLike {
  const engineFn = (
    jackpotEngine as {
      clearPrivateSuspectReveal?: (
        s: JackpotGameStateLike
      ) => JackpotGameStateLike;
    }
  ).clearPrivateSuspectReveal;
  if (typeof engineFn === "function") {
    return engineFn(state);
  }
  return { ...state, privateReveal: null };
}

function fallbackPostCode(
  state: JackpotGameStateLike,
  playerId: string,
  codeInput: string,
  noteInput?: string
): { state: JackpotGameStateLike; error?: string } {
  const engineFn = (
    jackpotEngine as {
      postCodeToPublicFeed?: (
        s: JackpotGameStateLike,
        pid: string,
        code: string,
        note?: string
      ) => { state: JackpotGameStateLike; error?: string };
    }
  ).postCodeToPublicFeed;
  if (typeof engineFn === "function") {
    return engineFn(state, playerId, codeInput, noteInput);
  }

  if (state.useSecretCode === false) {
    return { state, error: "Secret codes are turned off for this match." };
  }
  const cleanCode = codeInput.trim();
  if (!/^\d{4}$/.test(cleanCode)) {
    return { state, error: "Enter a 4-digit code." };
  }
  const player = state.players.find((p) => p.id === playerId);
  const team = state.teams.find((t) => t.id === player?.teamId);
  const entry: PublicCodeDropLike = {
    id: `drop-${Date.now()}`,
    senderName: player?.name ?? "Player",
    senderTeamName: team?.name ?? "Team",
    code: cleanCode,
    note: noteInput?.trim() || undefined,
    timestamp: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
  return {
    state: {
      ...state,
      publicFeed: [entry, ...state.publicFeed],
    },
  };
}

function normalizeEvenCount(n: number): 4 | 6 | 8 | 10 {
  if (n <= 4) return 4;
  if (n <= 6) return 6;
  if (n <= 8) return 8;
  return 10;
}

function isActiveJackpotState(raw: unknown): raw is JackpotGameStateLike {
  return Boolean(
    raw &&
      typeof raw === "object" &&
      Array.isArray((raw as JackpotGameStateLike).players) &&
      Array.isArray((raw as JackpotGameStateLike).teams)
  );
}

function readSecretCodePreference(raw: unknown): boolean {
  if (
    raw &&
    typeof raw === "object" &&
    typeof (raw as { useSecretCode?: unknown }).useSecretCode === "boolean"
  ) {
    return (raw as { useSecretCode: boolean }).useSecretCode;
  }
  return true;
}

function mergeRoomParticipantsIntoGame(
  state: JackpotGameStateLike,
  room: GameRoom
): JackpotGameStateLike {
  if (!room.participants || room.participants.length === 0) return state;

  const updatedPlayers: JackpotPlayerLike[] = [...state.players];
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
  const [useSecretCode, setUseSecretCode] = useState<boolean>(true);

  const [playerCount, setPlayerCount] = useState<4 | 6 | 8 | 10>(4);
  const [game, setGame] = useState<JackpotGameStateLike | null>(null);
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
          setUseSecretCode(readSecretCodePreference(found.gameState));
          if (isActiveJackpotState(found.gameState)) {
            const merged = mergeRoomParticipantsIntoGame(
              found.gameState,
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
      setUseSecretCode(readSecretCodePreference(updated.gameState));
      if (isActiveJackpotState(updated.gameState)) {
        const merged = mergeRoomParticipantsIntoGame(
          updated.gameState,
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

  const isTogetherMode = !room || room.jackpotMode !== "anywhere";

  const buildFreshMatch = (count: 4 | 6 | 8 | 10): JackpotGameStateLike => {
    const humanParticipants: JackpotParticipantInputLike[] =
      room && room.participants.length > 0
        ? room.participants.map((p, idx) => ({
            id: p.id,
            name: p.name,
            seatIndex: typeof p.seatIndex === "number" ? p.seatIndex : idx,
          }))
        : [{ id: myPlayerId, name: "You", seatIndex: 0 }];

    const shouldAddBots = !roomCode || fillEmptySeatsWithBots;
    const seats: (JackpotParticipantInputLike & { isBot?: boolean })[] =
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

    const effectiveSecretCode = isTogetherMode ? useSecretCode : true;
    const fresh = fallbackInitJackpot(count, seats, {
      useSecretCode: effectiveSecretCode,
    });
    fresh.players = fresh.players.map(
      (player: JackpotPlayerLike, idx: number) => ({
        ...player,
        isHuman: !seats[idx]?.isBot,
      })
    );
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
      if (fallbackCanCallJackpot(game, active.id)) {
        setGame((prev: JackpotGameStateLike | null) =>
          prev ? fallbackCallJackpot(prev, active.id) : prev
        );
        return;
      }
      if (active.hand.length > 0) {
        const cardToPass = active.hand[0];
        setGame((prev: JackpotGameStateLike | null) =>
          prev ? fallbackPassCard(prev, active.id, cardToPass.id) : prev
        );
      }
    }, 950);

    return () => clearTimeout(timer);
  }, [game, mySeatIndex]);

  if (loadingRoom) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 font-bold">
        Loading JACKPOT room #{roomCode}...
      </main>
    );
  }

  if (!game) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-5 flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-bold text-[#1A1418] hover:underline"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" /> WHOT CLUB
          </Link>
          <span className="rounded-full border border-[#1A1418] bg-[#C8B6E2] px-3 py-1 text-xs font-bold uppercase">
            {room ? `Room #${room.code}` : "Team Card Mode"}
          </span>
        </div>

        <section className="w-full rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-5 sm:p-8 wc-card-shadow">
          <h1 className="font-editorial text-3xl sm:text-4xl font-black text-[#1E40AF]">
            JACKPOT
          </h1>

          {room && (
            <div className="mt-4 rounded-2xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-black uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4 shrink-0" /> Real Players in Room (
                  {room.participants.length}/{room.maxPlayers})
                </span>
                <span className="font-code">#{room.code}</span>
              </div>

              <div className="mt-2.5 space-y-1.5">
                {room.participants.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#1A1418] bg-[#FBF7F0] px-3.5 py-2 text-sm font-bold"
                  >
                    <span className="truncate">
                      {p.name}{" "}
                      {p.id === myPlayerId && (
                        <span className="text-xs font-semibold text-[#1E40AF]">
                          (You)
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 rounded-full bg-[#F6D860] px-2.5 py-0.5 text-[11px] font-black uppercase">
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

          {isTogetherMode && (
            <div className="mt-5">
              <button
                type="button"
                onClick={() => {
                  const next = !useSecretCode;
                  setUseSecretCode(next);
                  if (roomCode) {
                    void updateRoomGameState(roomCode, { useSecretCode: next });
                  }
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 border-[#1A1418] px-4 py-3 text-left text-xs sm:text-sm font-bold transition-colors ${
                  useSecretCode
                    ? "bg-[#C8B6E2] text-[#1A1418]"
                    : "bg-[#F3ECE0] text-[#1A1418]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="h-4 w-4 shrink-0" />
                  <span>Together Mode: Play With Secret Code</span>
                </span>
                <span className="font-code shrink-0 rounded-lg border border-[#1A1418] bg-[#FBF7F0] px-2.5 py-0.5 text-xs font-black uppercase">
                  {useSecretCode ? "ON" : "OFF"}
                </span>
              </button>
            </div>
          )}

          {room && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setFillEmptySeatsWithBots((prev) => !prev)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 border-[#1A1418] px-4 py-3 text-left text-xs sm:text-sm font-bold transition-colors ${
                  fillEmptySeatsWithBots
                    ? "bg-[#F6D860] text-[#1A1418]"
                    : "bg-[#F3ECE0] text-[#1A1418]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Bot className="h-4 w-4 shrink-0" />
                  <span>Fill Remaining Seats With Bots</span>
                </span>
                <span className="font-code shrink-0 text-xs uppercase">
                  {fillEmptySeatsWithBots ? "ON" : "OFF"}
                </span>
              </button>
            </div>
          )}

          <div className="mt-6">
            <span className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
              Players (Even Teams)
            </span>
            <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {([4, 6, 8, 10] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setPlayerCount(count)}
                  className={`wc-btn rounded-xl px-3 py-2.5 font-editorial text-base sm:text-lg font-bold ${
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
            className="wc-btn mt-7 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1E40AF] py-4 font-editorial text-xl sm:text-2xl font-bold text-[#FBF7F0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-5 w-5 shrink-0" />
            {room && humanCount < 2 && !fillEmptySeatsWithBots
              ? "Waiting for 2+ Players..."
              : "Start JACKPOT"}
          </button>
        </section>
      </main>
    );
  }

  const human: JackpotPlayerLike =
    game.players.find((p: JackpotPlayerLike) => p.id === myPlayerId) ??
    game.players.find((p: JackpotPlayerLike) => p.seatIndex === mySeatIndex) ??
    game.players[0];

  const isHumanTurn =
    !game.finalWinnerTeamId &&
    game.players[game.currentTurnIndex]?.id === human.id;
  const partners = game.players.filter(
    (p: JackpotPlayerLike) => p.teamId === human.teamId && p.id !== human.id
  );
  const opponents = game.players.filter(
    (p: JackpotPlayerLike) => p.teamId !== human.teamId
  );
  const myTeam = game.teams.find(
    (t: JackpotTeamLike) => t.id === human.teamId
  );
  const winnerTeam = game.finalWinnerTeamId
    ? game.teams.find((t: JackpotTeamLike) => t.id === game.finalWinnerTeamId)
    : null;
  const myPrivateReveal =
    game.privateReveal && game.privateReveal.viewerId === human.id
      ? game.privateReveal
      : null;
  const secretCodeEnabled = game.useSecretCode !== false;

  const handlePublicDrop = (e: React.FormEvent) => {
    e.preventDefault();
    const res = fallbackPostCode(game, human.id, codeInput, noteInput);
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
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-between px-3 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1A1418] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#F6D860] px-3 py-1.5 text-xs sm:text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" /> WHOT CLUB
          </Link>
          <h1 className="font-editorial text-xl sm:text-2xl font-black text-[#1E40AF]">
            JACKPOT
          </h1>
          <span className="font-code rounded-full border border-[#1A1418] bg-[#C8B6E2] px-2.5 py-0.5 text-[11px] font-bold">
            J-A-C-K-P-O-T
          </span>
          {room && (
            <span className="font-code rounded-full border border-[#1A1418] bg-[#F6D860] px-2.5 py-0.5 text-[11px] font-black">
              #{room.code}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowRulesModal(true)}
          className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#FBF7F0] px-3 py-1.5 text-xs sm:text-sm font-bold"
        >
          <BookOpen className="h-4 w-4 shrink-0" /> Rules
        </button>
      </header>

      {myTeam && (
        <section className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border-2 border-[#1A1418] bg-[#F6D860] px-4 py-2.5 wc-card-shadow">
          {secretCodeEnabled ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase">
              <KeyRound className="h-4 w-4 shrink-0 text-[#1A1418]" />
              <span>{myTeam.name} Secret Code:</span>
              <span className="font-code rounded-lg border-2 border-[#1A1418] bg-[#FBF7F0] px-2.5 py-0.5 text-sm tracking-widest text-[#1A1418]">
                {myTeam.secretCode}
              </span>
            </div>
          ) : (
            <div className="text-xs font-black uppercase text-[#1A1418]">
              {myTeam.name} • Secret Code Off
            </div>
          )}
          <p className="text-xs font-bold text-[#1A1418]">
            Partner{partners.length === 1 ? "" : "s"}:{" "}
            <strong>
              {partners.length > 0
                ? partners.map((pt: JackpotPlayerLike) => pt.name).join(", ")
                : "Awaiting teammate"}
            </strong>
          </p>
        </section>
      )}

      <section className="my-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {game.teams.map((t: JackpotTeamLike) => {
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
                {fallbackLettersDisplay(t.lettersEarned)}
              </p>
              {isMine && secretCodeEnabled && (
                <p className="mt-0.5 text-[11px] font-bold text-[#1A1418]/75">
                  Code: {t.secretCode}
                </p>
              )}
            </div>
          );
        })}
      </section>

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
              onClick={() => setGame(fallbackClearReveal(game))}
              className="wc-btn shrink-0 rounded-lg bg-[#FBF7F0] p-1.5 text-[#1A1418]"
              aria-label="Close private reveal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {myPrivateReveal.shownCards.map((card: WhotCardData) => (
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

      <section className="my-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {game.players.map((p: JackpotPlayerLike, idx: number) => {
          const isTurn =
            game.currentTurnIndex === idx && !game.finalWinnerTeamId;
          const isMe = p.id === human.id;
          const isTeammate = p.teamId === human.teamId && !isMe;
          const playerTeam = game.teams.find(
            (tm: JackpotTeamLike) => tm.id === p.teamId
          );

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
                <span className="truncate text-xs sm:text-sm font-bold">
                  {p.name}{" "}
                  {isMe
                    ? "(You)"
                    : isTeammate
                    ? "(Partner)"
                    : `(${playerTeam?.name ?? "Opp"})`}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#1A1418] bg-[#5A142A] px-2 py-0.5 text-xs font-bold text-[#FBF7F0]">
                  <Layers className="h-3 w-3 text-[#F6D860]" /> {p.hand.length}
                </span>
              </div>
              <p className="mt-1 text-[11px] font-semibold text-[#1A1418]/75">
                {isTurn ? "Passing turn" : `Suspects left: ${p.suspectLeft}`}
              </p>
            </div>
          );
        })}
      </section>

      <section className="my-2 flex flex-col gap-3 rounded-2xl border-2 border-[#1A1418] bg-[#FBF7F0] p-4 wc-card-shadow">
        <p className="text-xs sm:text-sm font-bold text-[#1A1418]">
          {game.statusMessage}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={Boolean(game.finalWinnerTeamId)}
            onClick={() => setGame(fallbackCallJackpot(game, human.id))}
            className="wc-btn rounded-xl bg-[#C81D3B] px-4 py-2 text-xs sm:text-sm font-black uppercase text-[#FBF7F0] disabled:opacity-50"
          >
            Call JACKPOT (Partner)
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={suspectTargetId || opponents[0]?.id || ""}
              onChange={(e) => setSuspectTargetId(e.target.value)}
              disabled={Boolean(game.finalWinnerTeamId) || opponents.length === 0}
              className="rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-3 py-2 text-xs font-bold text-[#1A1418]"
            >
              {opponents.map((opp: JackpotPlayerLike) => (
                <option key={opp.id} value={opp.id}>
                  Suspect {opp.name} ({opp.suspectLeft} left)
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={
                Boolean(game.finalWinnerTeamId) ||
                human.suspectLeft <= 0 ||
                opponents.length === 0
              }
              onClick={() => {
                const target = suspectTargetId || opponents[0]?.id;
                if (target) {
                  setGame(fallbackCallSuspect(game, human.id, target));
                }
              }}
              className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#F4C2C9] px-3.5 py-2 text-xs font-black uppercase text-[#1A1418] disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5" /> SUSPECT
            </button>
          </div>
        </div>
      </section>

      <section className="my-2 rounded-3xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4 wc-card-shadow">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-bold">
            {human.name}&apos;s Cards ({human.hand.length}) —{" "}
            {isHumanTurn
              ? "Click 1 card to pass clockwise"
              : "Wait for your turn to pass"}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPeekTwoCards((prev) => !prev)}
              className="wc-btn inline-flex items-center gap-1 rounded-xl bg-[#FBF7F0] px-3 py-1 text-xs font-bold"
            >
              <Eye className="h-3.5 w-3.5" />
              {peekTwoCards ? "Hide Peek" : "Peek 2"}
            </button>
            {isHumanTurn && (
              <span className="rounded-full bg-[#1E40AF] px-3 py-0.5 text-xs font-bold text-[#FBF7F0]">
                Your Turn
              </span>
            )}
          </div>
        </div>

        <div className="flex items-end gap-2.5 overflow-x-auto pb-2 pt-2">
          {human.hand.map((card: WhotCardData, idx: number) => {
            const hiddenByPeek = peekTwoCards && idx >= 2;
            return (
              <div
                key={card.id}
                className={isHumanTurn && !hiddenByPeek ? "" : "opacity-80"}
              >
                <WhotCard
                  card={{ ...card, number: 0 }}
                  faceDown={hiddenByPeek}
                  size="sm"
                  disabled={!isHumanTurn || hiddenByPeek}
                  onClick={() =>
                    setGame(fallbackPassCard(game, human.id, card.id))
                  }
                />
              </div>
            );
          })}
        </div>
      </section>

      {secretCodeEnabled && (
        <section className="mt-2 rounded-2xl border-2 border-[#1A1418] bg-[#FBF7F0] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-black uppercase tracking-wider text-[#1A1418]">
              Public 4-Digit Code Feed
            </h2>
            <span className="text-[11px] font-semibold text-[#1A1418]/65">
              Optional table chatter
            </span>
          </div>

          <form
            onSubmit={handlePublicDrop}
            className="mt-2.5 flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              maxLength={4}
              value={codeInput}
              onChange={(e) =>
                setCodeInput(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="4-digit code"
              className="font-code w-full rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-3 py-2 text-sm font-black tracking-widest sm:w-36"
            />
            <input
              type="text"
              maxLength={60}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Optional note (e.g. checking shape)"
              className="flex-1 rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-3 py-2 text-xs font-bold"
            />
            <button
              type="submit"
              className="wc-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1418] px-4 py-2 text-xs font-bold text-[#FBF7F0]"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" /> Post Code
            </button>
          </form>

          {feedError && (
            <p className="mt-2 text-xs font-bold text-[#C81D3B]">{feedError}</p>
          )}

          {game.publicFeed.length > 0 && (
            <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto">
              {game.publicFeed.map((item: PublicCodeDropLike) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1A1418]/30 bg-[#F3ECE0] px-3 py-1.5 text-xs"
                >
                  <span>
                    <strong>{item.senderName}</strong> ({item.senderTeamName})
                    {item.note ? ` — ${item.note}` : ""}
                  </span>
                  <span className="font-code font-black">
                    {item.code} · {item.timestamp}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {showRulesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/60 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 wc-card-shadow">
            <h2 className="font-editorial text-2xl font-black">JACKPOT Rules</h2>
            <ul className="mt-4 space-y-2 text-sm">
              <li>• Teams of 2 race to spell <strong>J-A-C-K-P-O-T</strong> (7 letters).</li>
              <li>• Pass 1 card clockwise around the table (shapes only).</li>
              <li>
                • Call <strong>JACKPOT</strong> when your partner holds 4 of the same shape (+1 letter, refreshes partner&apos;s hand &amp; team code). False call costs 1 letter.
              </li>
              <li>
                • Use <strong>SUSPECT</strong> (3 per match) on an opponent to inspect 2 cards of different shapes—or refresh their hand if they cannot show 2 different shapes.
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

      {winnerTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1418]/65 p-4">
          <div className="w-full max-w-sm rounded-3xl border-2 border-[#1A1418] bg-[#F6D860] p-8 text-center wc-card-shadow">
            <h2 className="font-editorial text-3xl sm:text-4xl font-black text-[#1A1418]">
              {winnerTeam.name} Wins!
            </h2>
            <p className="mt-2 text-xs font-bold text-[#1A1418]/80">
              {game.winReason || "Completed J-A-C-K-P-O-T"}
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={startGame}
                className="wc-btn inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-[#1E40AF] py-3 text-sm font-bold text-[#FBF7F0]"
              >
                <RotateCcw className="h-4 w-4" /> Play Again
              </button>
              <Link
                href="/"
                className="wc-btn inline-block w-full rounded-2xl bg-[#C81D3B] py-3 text-sm font-bold text-[#FBF7F0]"
              >
                Return to WHOT CLUB
              </Link>
            </div>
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