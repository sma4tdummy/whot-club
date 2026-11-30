import { WhotCardData } from "@/types/game";

export interface JackpotTeam {
  id: string;
  name: string;
  shape: WhotCardData["shape"];
  secretCode: string;
  score: number;
  lettersEarned: number; // 0 to 7 -> J-A-C-K-P-O-T (7 = T wins)
}

export interface JackpotPlayer {
  id: string;
  seatIndex: number;
  name: string;
  teamId: string;
  isHuman: boolean;
  hand: WhotCardData[];
  suspectLeft: number; // 3 per player per match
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
  useSecretCode: boolean;
  publicFeed: PublicCodeDrop[];
  privateReveal: PrivateSuspectReveal | null;
  statusMessage: string;
  finalWinnerTeamId: string | null;
  winReason: string | null;
}

export interface JackpotParticipantInput {
  id: string;
  name: string;
  seatIndex?: number;
}

export interface JackpotGameOptions {
  useSecretCode?: boolean;
}

const JACKPOT_SHAPES: WhotCardData["shape"][] = [
  "circle",
  "triangle",
  "cross",
  "square",
  "star",
];

const JACKPOT_LETTERS = ["J", "A", "C", "K", "P", "O", "T"] as const;

export function getJackpotLettersDisplay(lettersEarned: number): string {
  const clamped = Math.max(0, Math.min(JACKPOT_LETTERS.length, lettersEarned));
  if (clamped === 0) return "—";
  return JACKPOT_LETTERS.slice(0, clamped).join("-");
}

function generateFourDigitCode(excludeCode?: string): string {
  let code = "";
  let attempts = 0;
  do {
    code = String(Math.floor(1000 + Math.random() * 9000));
    attempts++;
  } while (code === excludeCode && attempts < 20);
  return code;
}

function buildJackpotDeck(): WhotCardData[] {
  const deck: WhotCardData[] = [];
  let uid = 1;

  for (const shape of JACKPOT_SHAPES) {
    for (let copies = 0; copies < 4; copies++) {
      deck.push({
        id: `jp-card-${uid++}`,
        shape,
        number: 0, // Shapes only; numbers are not used in JACKPOT
      });
    }
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return deck;
}

function drawFreshHand(size = 4): WhotCardData[] {
  const safeSize = Math.max(4, size);
  const pool = buildJackpotDeck();
  return pool.slice(0, safeSize).map((card, idx) => ({
    ...card,
    id: `${card.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
  }));
}

function getPartnerPlayer(
  players: JackpotPlayer[],
  caller: JackpotPlayer
): JackpotPlayer | undefined {
  return players.find((p) => p.teamId === caller.teamId && p.id !== caller.id);
}

function hasFourOfSameShape(hand: WhotCardData[]): boolean {
  const counts = new Map<WhotCardData["shape"], number>();
  for (const card of hand) {
    if (card.shape === "whot") continue;
    const next = (counts.get(card.shape) ?? 0) + 1;
    counts.set(card.shape, next);
    if (next >= 4) return true;
  }
  return false;
}

/**
 * Picks up to 2 cards with distinct shapes from a player's hand for SUSPECT review.
 */
function pickTwoDistinctShapeCards(hand: WhotCardData[]): {
  shownCards: WhotCardData[];
  hasTwoDifferentShapes: boolean;
} {
  const seenShapes = new Set<WhotCardData["shape"]>();
  const distinctCards: WhotCardData[] = [];

  for (const card of hand) {
    if (!seenShapes.has(card.shape)) {
      seenShapes.add(card.shape);
      distinctCards.push(card);
      if (distinctCards.length === 2) {
        return { shownCards: distinctCards, hasTwoDifferentShapes: true };
      }
    }
  }

  return {
    shownCards: hand.slice(0, 2),
    hasTwoDifferentShapes: false,
  };
}

export function initJackpotGame(
  totalPlayers: 4 | 6 | 8 | 10,
  participants: JackpotParticipantInput[] = [],
  options: JackpotGameOptions = {}
): JackpotGameState {
  const evenTotal: 4 | 6 | 8 | 10 =
    totalPlayers === 4 ||
    totalPlayers === 6 ||
    totalPlayers === 8 ||
    totalPlayers === 10
      ? totalPlayers
      : 4;

  const teamCount = evenTotal / 2;
  const teams: JackpotTeam[] = Array.from({ length: teamCount }, (_, i) => ({
    id: `team-${i + 1}`,
    name: `Team ${i + 1}`,
    shape: JACKPOT_SHAPES[i % JACKPOT_SHAPES.length],
    secretCode: generateFourDigitCode(),
    score: 0,
    lettersEarned: 0,
  }));

  const deck = buildJackpotDeck();
  let deckCursor = 0;

  const players: JackpotPlayer[] = Array.from(
    { length: evenTotal },
    (_, seat) => {
      const matched =
        participants.find((p) => p.seatIndex === seat) ?? participants[seat];
      const hand = deck.slice(deckCursor, deckCursor + 4);
      deckCursor += 4;
      const team = teams[seat % teamCount];

      return {
        id: matched?.id || `jp-player-${seat + 1}`,
        seatIndex: seat,
        name: matched?.name || `Player ${seat + 1}`,
        teamId: team.id,
        isHuman: seat === 0,
        hand,
        suspectLeft: 3,
      };
    }
  );

  const useSecretCode = options.useSecretCode ?? true;

  return {
    teams,
    players,
    currentTurnIndex: 0,
    passingHolderId: players[0]?.id ?? "",
    useSecretCode,
    publicFeed: [],
    privateReveal: null,
    statusMessage: `JACKPOT started! ${players[0]?.name ?? "Player 1"} starts by passing 1 card clockwise.`,
    finalWinnerTeamId: null,
    winReason: null,
  };
}

/**
 * Pass 1 card clockwise around the table (shapes only).
 */
export function passCardClockwise(
  state: JackpotGameState,
  playerId: string,
  cardId: string
): JackpotGameState {
  if (state.finalWinnerTeamId || state.players.length === 0) return state;

  const senderIndex = state.players.findIndex((p) => p.id === playerId);
  if (senderIndex === -1 || senderIndex !== state.currentTurnIndex) {
    return state;
  }

  const sender = state.players[senderIndex];
  const cardToPass = sender.hand.find((c) => c.id === cardId);
  if (!cardToPass) return state;

  const receiverIndex = (senderIndex + 1) % state.players.length;
  const receiver = state.players[receiverIndex];

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === senderIndex) {
      return {
        ...p,
        hand: p.hand.filter((c) => c.id !== cardId),
      };
    }
    if (idx === receiverIndex) {
      return {
        ...p,
        hand: [...p.hand, cardToPass],
      };
    }
    return p;
  });

  return {
    ...state,
    players: updatedPlayers,
    currentTurnIndex: receiverIndex,
    passingHolderId: receiver.id,
    statusMessage: `${sender.name} passed a ${cardToPass.shape} card clockwise to ${receiver.name}.`,
  };
}

export function canCallJackpot(
  state: JackpotGameState,
  callerId: string
): boolean {
  if (state.finalWinnerTeamId) return false;
  const caller = state.players.find((p) => p.id === callerId);
  if (!caller) return false;
  const partner = getPartnerPlayer(state.players, caller);
  if (!partner) return false;
  return hasFourOfSameShape(partner.hand);
}

/**
 * Call JACKPOT on behalf of your partner:
 * - Valid when partner holds 4 matching shapes -> +1 J-A-C-K-P-O-T letter,
 *   refreshes ONLY partner's cards, and refreshes the team's secret code.
 * - False call -> -1 J-A-C-K-P-O-T letter (min 0).
 * - First team to reach 7 letters (T) wins the match.
 */
export function callJackpot(
  state: JackpotGameState,
  callerId: string
): JackpotGameState {
  if (state.finalWinnerTeamId || state.players.length === 0) return state;

  const caller = state.players.find((p) => p.id === callerId);
  if (!caller) return state;

  const partner = getPartnerPlayer(state.players, caller);
  if (!partner) {
    return {
      ...state,
      statusMessage: `${caller.name} has no partner at the table to call JACKPOT for.`,
    };
  }

  const teamIndex = state.teams.findIndex((t) => t.id === caller.teamId);
  if (teamIndex === -1) return state;

  const currentTeam = state.teams[teamIndex];
  const validJackpot = hasFourOfSameShape(partner.hand);

  if (validJackpot) {
    const nextLetters = Math.min(
      JACKPOT_LETTERS.length,
      currentTeam.lettersEarned + 1
    );
    const nextSecretCode = state.useSecretCode
      ? generateFourDigitCode(currentTeam.secretCode)
      : currentTeam.secretCode;

    const updatedTeams = state.teams.map((t, idx) =>
      idx === teamIndex
        ? {
            ...t,
            lettersEarned: nextLetters,
            secretCode: nextSecretCode,
            score: (t.score ?? 0) + 1,
          }
        : t
    );

    const updatedPlayers = state.players.map((p) =>
      p.id === partner.id
        ? {
            ...p,
            hand: drawFreshHand(Math.max(4, partner.hand.length)),
          }
        : p
    );

    const wonMatch = nextLetters >= JACKPOT_LETTERS.length;
    const progressText = getJackpotLettersDisplay(nextLetters);

    return {
      ...state,
      teams: updatedTeams,
      players: updatedPlayers,
      statusMessage: wonMatch
        ? `${caller.name} called JACKPOT for ${partner.name}! ${currentTeam.name} completed ${progressText} and won!`
        : `${caller.name} called JACKPOT for ${partner.name}! ${currentTeam.name} earned "${JACKPOT_LETTERS[nextLetters - 1]}" (${progressText}); ${partner.name}'s cards refreshed.`,
      finalWinnerTeamId: wonMatch ? currentTeam.id : null,
      winReason: wonMatch
        ? `${currentTeam.name} reached T in J-A-C-K-P-O-T.`
        : null,
    };
  }

  const penalizedLetters = Math.max(0, currentTeam.lettersEarned - 1);
  const updatedTeams = state.teams.map((t, idx) =>
    idx === teamIndex
      ? {
          ...t,
          lettersEarned: penalizedLetters,
        }
      : t
  );

  return {
    ...state,
    teams: updatedTeams,
    statusMessage: `False JACKPOT call by ${caller.name} for ${partner.name}! ${currentTeam.name} loses a letter (${getJackpotLettersDisplay(penalizedLetters)}).`,
  };
}

/**
 * SUSPECT an opponent (up to 3 times per player per match):
 * - Privately shows the accuser 2 cards of different shapes from the target's hand.
 * - If the target cannot show 2 different shapes, refreshes ONLY the target's hand.
 */
export function callSuspect(
  state: JackpotGameState,
  accuserId: string,
  targetPlayerId: string
): JackpotGameState {
  if (state.finalWinnerTeamId || state.players.length === 0) return state;

  const accuser = state.players.find((p) => p.id === accuserId);
  const target = state.players.find((p) => p.id === targetPlayerId);
  if (!accuser || !target) return state;

  if (accuser.teamId === target.teamId) {
    return {
      ...state,
      statusMessage: `You can only use SUSPECT on an opponent, not ${target.name}.`,
    };
  }

  if (accuser.suspectLeft <= 0) {
    return {
      ...state,
      statusMessage: `${accuser.name} has no SUSPECT calls remaining.`,
    };
  }

  const { shownCards, hasTwoDifferentShapes } = pickTwoDistinctShapeCards(
    target.hand
  );
  const shouldRefreshTarget = !hasTwoDifferentShapes;

  const updatedPlayers = state.players.map((p) => {
    if (p.id === accuser.id) {
      return {
        ...p,
        suspectLeft: Math.max(0, p.suspectLeft - 1),
      };
    }
    if (shouldRefreshTarget && p.id === target.id) {
      return {
        ...p,
        hand: drawFreshHand(Math.max(4, target.hand.length)),
      };
    }
    return p;
  });

  const summary = hasTwoDifferentShapes
    ? `${target.name} showed 2 cards with different shapes.`
    : `${target.name} could not show 2 different shapes — only ${target.name}'s cards were refreshed.`;

  const reveal: PrivateSuspectReveal = {
    id: `suspect-${Date.now()}`,
    viewerId: accuser.id,
    targetId: target.id,
    targetName: target.name,
    shownCards,
    hasTwoDifferentShapes,
    refreshedTargetHand: shouldRefreshTarget,
    summary,
  };

  return {
    ...state,
    players: updatedPlayers,
    privateReveal: reveal,
    statusMessage: shouldRefreshTarget
      ? `${accuser.name} called SUSPECT on ${target.name} — ${target.name}'s cards refreshed.`
      : `${accuser.name} called SUSPECT on ${target.name} and privately inspected 2 cards.`,
  };
}

export function clearPrivateSuspectReveal(
  state: JackpotGameState
): JackpotGameState {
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
  if (!state.useSecretCode) {
    return {
      state,
      error: "Secret code feed is turned off for this match.",
    };
  }

  const cleanCode = codeInput.trim();
  if (!/^\d{4}$/.test(cleanCode)) {
    return {
      state,
      error: "Enter a 4-digit code.",
    };
  }

  const sender = state.players.find((p) => p.id === playerId);
  const team = state.teams.find((t) => t.id === sender?.teamId);

  const entry: PublicCodeDrop = {
    id: `feed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderName: sender?.name ?? "Player",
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