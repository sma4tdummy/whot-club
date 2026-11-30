import { CardShape, WhotCardData } from "@/types/game";

export type JackpotShape = Exclude<CardShape, "whot">;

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

export interface JackpotGameState {
  teams: JackpotTeam[];
  players: JackpotPlayer[];
  currentTurnIndex: number;
  passingHolderId: string;
  roundNumber: number;
  publicFeed: PublicCodeDrop[];
  statusMessage: string;
  roundWinnerTeamId: string | null;
  roundEndReason: string | null;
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

function hasFourOfSameShape(hand: WhotCardData[]): JackpotShape | null {
  for (const shape of ALL_SHAPES) {
    if (hand.filter((c) => c.shape === shape).length >= 4) {
      return shape;
    }
  }
  return null;
}

function dealRoundCards(
  teams: JackpotTeam[],
  players: JackpotPlayer[],
  starterIndex: number
): { players: JackpotPlayer[]; passingHolderId: string } {
  // Always use at least 4 distinct shapes (or 5 shapes for 10 players)
  // so every player without the passing card gets 4 different shapes.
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
        number: i + 1,
      });
    }
  });

  shapesInPlay.forEach((shape) => {
    buckets[shape] = shuffle(buckets[shape]);
  });

  // Give each player 4 distinct shapes
  const hands: WhotCardData[][] = players.map((_, playerIdx) => {
    const chosenShapes = shuffle(shapesInPlay).slice(0, 4);
    return chosenShapes.map((shape) => {
      const card = buckets[shape].pop();
      return (
        card ?? {
          id: `jp-${cardId++}`,
          shape,
          number: playerIdx + 1,
        }
      );
    });
  });

  // Give the 1 extra passing card to the starter (can match a shape they already hold)
  const passingShape =
    hands[starterIndex][
      Math.floor(Math.random() * hands[starterIndex].length)
    ].shape;

  hands[starterIndex].push({
    id: `jp-${cardId++}`,
    shape: passingShape,
    number: players.length + 1,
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

  const activePlayers = rawPlayers.length > 0 ? rawPlayers : [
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

  const dealt = dealRoundCards(teams, activePlayers, 0);

  return {
    teams,
    players: dealt.players,
    currentTurnIndex: 0,
    passingHolderId: dealt.passingHolderId,
    roundNumber: 1,
    publicFeed: [],
    statusMessage: `Round 1 started. Tap a card to pass clockwise.`,
    roundWinnerTeamId: null,
    roundEndReason: null,
  };
}

export function passCardClockwise(
  state: JackpotGameState,
  playerId: string,
  cardId: string
): JackpotGameState {
  if (state.roundWinnerTeamId) return state;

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

export function canCallJackpot(player: JackpotPlayer): boolean {
  return hasFourOfSameShape(player.hand) !== null;
}

export function callJackpot(
  state: JackpotGameState,
  callerId: string
): JackpotGameState {
  if (state.roundWinnerTeamId) return state;

  const caller = state.players.find((p) => p.id === callerId);
  if (!caller) return state;

  const matchedShape = hasFourOfSameShape(caller.hand);
  if (!matchedShape) {
    return {
      ...state,
      statusMessage: `${caller.name} needs 4 cards of the same shape to call JACKPOT.`,
    };
  }

  const callerTeam = state.teams.find((t) => t.id === caller.teamId);
  if (!callerTeam) return state;

  const updatedTeams = state.teams.map((t) =>
    t.id === callerTeam.id ? { ...t, score: t.score + 1 } : t
  );

  return {
    ...state,
    teams: updatedTeams,
    roundWinnerTeamId: callerTeam.id,
    roundEndReason: `${caller.name} called JACKPOT with 4 ${matchedShape.toUpperCase()} cards.`,
    statusMessage: `JACKPOT! ${callerTeam.name} wins Round ${state.roundNumber}.`,
  };
}

export function callSuspect(
  state: JackpotGameState,
  accuserId: string,
  targetPlayerId: string
): JackpotGameState {
  if (state.roundWinnerTeamId) return state;

  const accuserIndex = state.players.findIndex((p) => p.id === accuserId);
  const target = state.players.find((p) => p.id === targetPlayerId);
  if (accuserIndex === -1 || !target || accuserId === targetPlayerId) {
    return state;
  }

  const accuser = state.players[accuserIndex];
  if (accuser.suspectLeft <= 0) {
    return {
      ...state,
      statusMessage: `${accuser.name} has 0 SUSPECT calls left.`,
    };
  }

  const matchedShape = hasFourOfSameShape(target.hand);
  const nextSuspectLeft = accuser.suspectLeft - 1;
  const updatedPlayers = state.players.map((p, idx) =>
    idx === accuserIndex ? { ...p, suspectLeft: nextSuspectLeft } : p
  );

  if (matchedShape) {
    const accuserTeam = state.teams.find((t) => t.id === accuser.teamId)!;
    const updatedTeams = state.teams.map((t) =>
      t.id === accuserTeam.id ? { ...t, score: t.score + 1 } : t
    );

    return {
      ...state,
      teams: updatedTeams,
      players: updatedPlayers,
      roundWinnerTeamId: accuserTeam.id,
      roundEndReason: `${accuser.name} caught ${target.name} with 4 ${matchedShape.toUpperCase()} cards.`,
      statusMessage: `SUSPECT HIT! ${accuserTeam.name} wins Round ${state.roundNumber}.`,
    };
  } else {
    return {
      ...state,
      players: updatedPlayers,
      statusMessage: `FALSE SUSPECT! ${target.name} does not have 4 of a kind. ${accuser.name} has ${nextSuspectLeft} SUSPECT left.`,
    };
  }
}

export function startNextJackpotRound(state: JackpotGameState): JackpotGameState {
  const nextRound = state.roundNumber + 1;
  const starterIndex = (nextRound - 1) % state.players.length;
  const dealt = dealRoundCards(state.teams, state.players, starterIndex);

  return {
    ...state,
    players: dealt.players,
    currentTurnIndex: starterIndex,
    passingHolderId: dealt.passingHolderId,
    roundNumber: nextRound,
    publicFeed: [],
    roundWinnerTeamId: null,
    roundEndReason: null,
    statusMessage: `Round ${nextRound} started. Tap a card to pass clockwise.`,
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