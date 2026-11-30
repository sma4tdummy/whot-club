import { CardShape, WhotCardData } from "@/types/game";

export type JackpotShape = Exclude<CardShape, "whot">;

export const JACKPOT_LETTERS = ["J", "A", "C", "K", "P", "O", "T"] as const;

export interface JackpotParticipantInput {
  id: string;
  name: string;
  seatIndex?: number;
}

export interface JackpotTeam {
  id: string;
  name: string;
  shape: JackpotShape;
  secretCode: string;
  score: number;
  lettersEarned: number; // 0..7 -> spells J-A-C-K-P-O-T
}

export interface JackpotPlayer {
  id: string;
  seatIndex: number;
  name: string;
  teamId: string;
  isHuman: boolean;
  hand: WhotCardData[];
  suspectLeft: number;
}

export interface PublicCodeDrop {
  id: string;
  senderName: string;
  senderTeamName: string;
  code: string;
  note?: string;
  timestamp: string;
}

export interface PrivateSuspectReveal {
  id: string;
  viewerId: string;
  targetId: string;
  targetName: string;
  shownCards: WhotCardData[];
  hasTwoDifferentShapes: boolean;
  refreshedTargetHand: boolean;
  summary: string;
}

export interface JackpotGameState {
  teams: JackpotTeam[];
  players: JackpotPlayer[];
  currentTurnIndex: number;
  passingHolderId: string;
  publicFeed: PublicCodeDrop[];
  privateReveal: PrivateSuspectReveal | null;
  statusMessage: string;
  finalWinnerTeamId: string | null;
  winReason: string | null;
}

const ALL_SHAPES: JackpotShape[] = [
  "circle",
  "triangle",
  "cross",
  "square",
  "star",
];

function generateFourDigitCode(existing: Set<string>): string {
  let code = "";
  do {
    code = Math.floor(1000 + Math.random() * 9000).toString();
  } while (existing.has(code));
  existing.add(code);
  return code;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getJackpotLettersDisplay(lettersEarned: number): string {
  const clamped = Math.max(0, Math.min(JACKPOT_LETTERS.length, lettersEarned));
  return clamped === 0 ? "—" : JACKPOT_LETTERS.slice(0, clamped).join("-");
}

export function getFourOfSameShape(hand: WhotCardData[]): JackpotShape | null {
  for (const shape of ALL_SHAPES) {
    if (hand.filter((c) => c.shape === shape).length >= 4) {
      return shape;
    }
  }
  return null;
}

export function hasTwoDifferentShapes(hand: WhotCardData[]): boolean {
  const distinctShapes = new Set(
    hand
      .map((c) => c.shape)
      .filter((s): s is JackpotShape => s !== "whot")
  );
  return distinctShapes.size >= 2;
}

function pickTwoCardsToShow(hand: WhotCardData[]): WhotCardData[] {
  if (hand.length <= 2) return [...hand];
  const distinctShapes = new Set(
    hand
      .map((c) => c.shape)
      .filter((s): s is JackpotShape => s !== "whot")
  );

  if (distinctShapes.size >= 2) {
    const chosen: WhotCardData[] = [];
    const seen = new Set<string>();
    for (const card of hand) {
      if (!seen.has(card.shape)) {
        chosen.push(card);
        seen.add(card.shape);
      }
      if (chosen.length === 2) break;
    }
    return chosen;
  }

  return hand.slice(0, 2);
}

function createRefreshedHand(
  players: JackpotPlayer[],
  targetPlayerId: string,
  seedCounterRef: { value: number }
): WhotCardData[] {
  const target = players.find((p) => p.id === targetPlayerId);
  const desiredCount = Math.max(4, target?.hand.length ?? 4);
  const activeShapeCount = Math.max(4, Math.ceil(players.length / 2));
  const shapesInPlay = ALL_SHAPES.slice(0, activeShapeCount);

  // Build a fresh hand with at least two different shapes so play can continue smoothly
  const baseShapes = shuffle(shapesInPlay);
  const freshHand: WhotCardData[] = [];

  for (let i = 0; i < desiredCount; i++) {
    const shape =
      i < 2
        ? baseShapes[i % baseShapes.length]
        : shapesInPlay[Math.floor(Math.random() * shapesInPlay.length)];
    freshHand.push({
      id: `jp-ref-${Date.now()}-${seedCounterRef.value++}`,
      shape,
      number: 0, // Shapes-only in JACKPOT
    });
  }

  return shuffle(freshHand);
}

function dealInitialCards(
  teams: JackpotTeam[],
  players: JackpotPlayer[],
  starterIndex: number
): { players: JackpotPlayer[]; passingHolderId: string } {
  const activeShapeCount = Math.max(4, teams.length);
  const shapesInPlay = ALL_SHAPES.slice(0, activeShapeCount);

  const buckets: Record<JackpotShape, WhotCardData[]> = {
    circle: [],
    triangle: [],
    cross: [],
    square: [],
    star: [],
  };

  let cardId = 1;
  shapesInPlay.forEach((shape) => {
    for (let i = 0; i < players.length; i++) {
      buckets[shape].push({
        id: `jp-${cardId++}`,
        shape,
        number: 0, // Shapes-only in JACKPOT
      });
    }
  });

  shapesInPlay.forEach((shape) => {
    buckets[shape] = shuffle(buckets[shape]);
  });

  const hands: WhotCardData[][] = players.map(() => {
    const chosenShapes = shuffle(shapesInPlay).slice(0, 4);
    return chosenShapes.map((shape) => {
      const card = buckets[shape].pop();
      return (
        card ?? {
          id: `jp-${cardId++}`,
          shape,
          number: 0,
        }
      );
    });
  });

  const passingShape =
    hands[starterIndex][
      Math.floor(Math.random() * hands[starterIndex].length)
    ].shape;

  hands[starterIndex].push({
    id: `jp-${cardId++}`,
    shape: passingShape,
    number: 0,
  });

  return {
    players: players.map((p, idx) => ({
      ...p,
      hand: shuffle(hands[idx]),
    })),
    passingHolderId: players[starterIndex].id,
  };
}

export function initJackpotGame(
  totalPlayers: 4 | 6 | 8 | 10,
  participantsInput?: JackpotParticipantInput[]
): JackpotGameState {
  const teamCount = totalPlayers / 2;
  const usedCodes = new Set<string>();

  const teams: JackpotTeam[] = Array.from({ length: teamCount }, (_, i) => ({
    id: `team-${i + 1}`,
    name: `Team ${i + 1}`,
    shape: ALL_SHAPES[i],
    secretCode: generateFourDigitCode(usedCodes),
    score: 0,
    lettersEarned: 0,
  }));

  const botNames = [
    "Zainab",
    "Kemi",
    "Tobi",
    "Sade",
    "Femi",
    "Ngozi",
    "Bola",
    "Chidi",
    "Yemi",
  ];

  const humans = (participantsInput ?? []).slice(0, totalPlayers);
  const rawPlayers: JackpotPlayer[] = [];
  let botCursor = 0;

  for (let seat = 0; seat < totalPlayers; seat++) {
    const teamIndex = seat % teamCount;
    const humanAtSeat =
      humans.find((h) => h.seatIndex === seat) ??
      (seat < humans.length ? humans[seat] : undefined);

    if (humanAtSeat) {
      rawPlayers.push({
        id: humanAtSeat.id || `jp-p-${seat + 1}`,
        seatIndex:
          typeof humanAtSeat.seatIndex === "number" ? humanAtSeat.seatIndex : seat,
        name: humanAtSeat.name || `Player ${seat + 1}`,
        teamId: teams[teamIndex].id,
        isHuman: true,
        hand: [],
        suspectLeft: 3,
      });
    } else if (humans.length <= 1) {
      rawPlayers.push({
        id: `jp-bot-${seat + 1}`,
        seatIndex: seat,
        name: `${botNames[botCursor++ % botNames.length]} (Bot)`,
        teamId: teams[teamIndex].id,
        isHuman: false,
        hand: [],
        suspectLeft: 3,
      });
    }
  }

  const activePlayers =
    rawPlayers.length > 0
      ? rawPlayers
      : [
          {
            id: "jp-p-1",
            seatIndex: 0,
            name: "You",
            teamId: teams[0].id,
            isHuman: true,
            hand: [],
            suspectLeft: 3,
          },
        ];

  const dealt = dealInitialCards(teams, activePlayers, 0);

  return {
    teams,
    players: dealt.players,
    currentTurnIndex: 0,
    passingHolderId: dealt.passingHolderId,
    publicFeed: [],
    privateReveal: null,
    statusMessage:
      "JACKPOT started! Pass shapes clockwise, call JACKPOT for your partner when they have 4 matching shapes, and reach T to win.",
    finalWinnerTeamId: null,
    winReason: null,
  };
}

export function passCardClockwise(
  state: JackpotGameState,
  playerId: string,
  cardId: string
): JackpotGameState {
  if (state.finalWinnerTeamId) return state;

  const senderIndex = state.players.findIndex((p) => p.id === playerId);
  if (senderIndex !== state.currentTurnIndex) return state;

  const sender = state.players[senderIndex];
  const card = sender.hand.find((c) => c.id === cardId);
  if (!card) return state;

  const receiverIndex = (senderIndex + 1) % state.players.length;
  const receiver = state.players[receiverIndex];

  const updatedPlayers = state.players.map((p, idx) => {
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
    players: updatedPlayers,
    currentTurnIndex: receiverIndex,
    passingHolderId: receiver.id,
    statusMessage: `${sender.name} passed clockwise to ${receiver.name}.`,
  };
}

export function getPartnerForPlayer(
  players: JackpotPlayer[],
  player: JackpotPlayer
): JackpotPlayer | undefined {
  return players.find((p) => p.teamId === player.teamId && p.id !== player.id);
}

export function canCallJackpot(
  state: JackpotGameState,
  callerId: string
): boolean {
  if (state.finalWinnerTeamId) return false;
  const caller = state.players.find((p) => p.id === callerId);
  if (!caller) return false;
  const partner = getPartnerForPlayer(state.players, caller);
  if (!partner) return false;
  return getFourOfSameShape(partner.hand) !== null;
}

export function callJackpot(
  state: JackpotGameState,
  callerId: string
): JackpotGameState {
  if (state.finalWinnerTeamId) return state;

  const caller = state.players.find((p) => p.id === callerId);
  if (!caller) return state;

  const callerTeam = state.teams.find((t) => t.id === caller.teamId);
  if (!callerTeam) return state;

  const partner = getPartnerForPlayer(state.players, caller);
  if (!partner) {
    return {
      ...state,
      statusMessage: `${caller.name} needs a partner on ${callerTeam.name} to call JACKPOT.`,
    };
  }

  const partnerMatchedShape = getFourOfSameShape(partner.hand);
  const seedCounter = { value: 1 };

  // Wrong / premature call: partner does NOT have 4 of the same shape yet -> minus 1 letter
  if (!partnerMatchedShape) {
    const nextLetters = Math.max(0, callerTeam.lettersEarned - 1);
    const updatedTeams = state.teams.map((t) =>
      t.id === callerTeam.id
        ? { ...t, lettersEarned: nextLetters, score: nextLetters }
        : t
    );

    return {
      ...state,
      teams: updatedTeams,
      statusMessage: `Missed JACKPOT! ${caller.name} called JACKPOT for ${partner.name}, who does not have 4 matching shapes yet. ${callerTeam.name} loses a letter (${getJackpotLettersDisplay(nextLetters)}).`,
    };
  }

  // Valid call: partner has 4 matching shapes -> advance J-A-C-K-P-O-T and refresh ONLY the partner's hand
  const nextLetters = Math.min(
    JACKPOT_LETTERS.length,
    callerTeam.lettersEarned + 1
  );
  const earnedLetter = JACKPOT_LETTERS[nextLetters - 1];
  const updatedTeams = state.teams.map((t) =>
    t.id === callerTeam.id
      ? { ...t, lettersEarned: nextLetters, score: nextLetters }
      : t
  );

  const refreshedPartnerHand = createRefreshedHand(
    state.players,
    partner.id,
    seedCounter
  );
  const updatedPlayers = state.players.map((p) =>
    p.id === partner.id ? { ...p, hand: refreshedPartnerHand } : p
  );

  const wonGame = nextLetters >= JACKPOT_LETTERS.length;

  return {
    ...state,
    teams: updatedTeams,
    players: updatedPlayers,
    finalWinnerTeamId: wonGame ? callerTeam.id : null,
    winReason: wonGame
      ? `${callerTeam.name} completed J-A-C-K-P-O-T when ${caller.name} called JACKPOT for ${partner.name}!`
      : null,
    statusMessage: wonGame
      ? `FINAL WINNER! ${callerTeam.name} reached T in J-A-C-K-P-O-T! ${partner.name}'s cards refreshed.`
      : `JACKPOT for ${partner.name}! ${caller.name} earned "${earnedLetter}" (${getJackpotLettersDisplay(nextLetters)}) for ${callerTeam.name}. Only ${partner.name}'s cards refreshed.`,
  };
}

export function callSuspect(
  state: JackpotGameState,
  accuserId: string,
  targetPlayerId: string
): JackpotGameState {
  if (state.finalWinnerTeamId) return state;

  const accuserIndex = state.players.findIndex((p) => p.id === accuserId);
  const targetIndex = state.players.findIndex((p) => p.id === targetPlayerId);
  if (accuserIndex === -1 || targetIndex === -1 || accuserId === targetPlayerId) {
    return state;
  }

  const accuser = state.players[accuserIndex];
  const target = state.players[targetIndex];

  // Cannot suspect your own partner—opponents only
  if (accuser.teamId === target.teamId) {
    return {
      ...state,
      statusMessage: `You cannot SUSPECT your partner (${target.name}). Choose an opponent.`,
    };
  }

  if (accuser.suspectLeft <= 0) {
    return {
      ...state,
      statusMessage: `${accuser.name} has 0 SUSPECT calls left.`,
    };
  }

  const shownCards = pickTwoCardsToShow(target.hand);
  const targetHasTwoDifferentShapes = hasTwoDifferentShapes(target.hand);
  const nextSuspectLeft = accuser.suspectLeft - 1;
  const seedCounter = { value: 1 };

  // If the suspected player cannot show two different shapes, only their cards refresh
  const shouldRefreshTarget = !targetHasTwoDifferentShapes;
  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === accuserIndex) {
      return { ...p, suspectLeft: nextSuspectLeft };
    }
    if (idx === targetIndex && shouldRefreshTarget) {
      return {
        ...p,
        hand: createRefreshedHand(state.players, target.id, seedCounter),
      };
    }
    return p;
  });

  const reveal: PrivateSuspectReveal = {
    id: `reveal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    viewerId: accuser.id,
    targetId: target.id,
    targetName: target.name,
    shownCards,
    hasTwoDifferentShapes: targetHasTwoDifferentShapes,
    refreshedTargetHand: shouldRefreshTarget,
    summary: shouldRefreshTarget
      ? `${target.name} could not show two different shapes — only ${target.name}'s cards refreshed.`
      : `${target.name} showed two different shapes privately to ${accuser.name}.`,
  };

  return {
    ...state,
    players: updatedPlayers,
    privateReveal: reveal,
    statusMessage: shouldRefreshTarget
      ? `SUSPECT caught ${target.name}! They could not show two different shapes, so only ${target.name}'s cards refreshed.`
      : `${accuser.name} suspected ${target.name}. ${target.name} showed two different shapes privately to ${accuser.name}.`,
  };
}

export function clearPrivateSuspectReveal(
  state: JackpotGameState
): JackpotGameState {
  if (!state.privateReveal) return state;
  return {
    ...state,
    privateReveal: null,
  };
}

export function postCodeToPublicFeed(
  state: JackpotGameState,
  playerId: string,
  codeInput: string,
  noteInput?: string
): { state: JackpotGameState; error?: string } {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return { state, error: "Player not found." };

  const team = state.teams.find((t) => t.id === player.teamId);
  if (!team) return { state, error: "Team not found." };

  const cleanCode = codeInput.trim();
  if (!/^\d{4}$/.test(cleanCode)) {
    return { state, error: "Enter a 4-digit code." };
  }

  const entry: PublicCodeDrop = {
    id: `drop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderName: player.name,
    senderTeamName: team.name,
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