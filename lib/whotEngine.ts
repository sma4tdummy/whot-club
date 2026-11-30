import { CardShape, WhotCardData } from "@/types/game";

export interface WhotHouseRules {
  startingHandSize: number;
  holdOn: boolean;        // 1
  pickTwo: boolean;       // 2
  pickThree: boolean;     // 5
  suspension: boolean;    // 8
  generalMarket: boolean; // 14
}

export interface WhotGameParticipantInput {
  id: string;
  name: string;
  seatIndex?: number;
}

export interface WhotPlayer {
  id: string;
  seatIndex: number;
  name: string;
  isHuman: boolean;
  hand: WhotCardData[];
}

export interface WhotGameState {
  players: WhotPlayer[];
  currentPlayerIndex: number;
  market: WhotCardData[];
  discardPile: WhotCardData[];
  activeShape: Exclude<CardShape, "whot">;
  pendingPenalty: {
    type: "pickTwo" | "pickThree" | null;
    count: number;
  };
  awaitingShapeChoice: boolean;
  statusMessage: string;
  winner: WhotPlayer | null;
  rules: WhotHouseRules;
}

const SHAPE_NUMBERS: Record<Exclude<CardShape, "whot">, number[]> = {
  circle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
  triangle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
  cross: [1, 2, 3, 5, 7, 10, 11, 13, 14],
  square: [1, 2, 3, 5, 7, 10, 11, 13, 14],
  star: [1, 2, 3, 4, 5, 7, 8],
};

export function createWhotDeck(): WhotCardData[] {
  const deck: WhotCardData[] = [];
  let idx = 1;

  (Object.keys(SHAPE_NUMBERS) as Exclude<CardShape, "whot">[]).forEach(
    (shape) => {
      SHAPE_NUMBERS[shape].forEach((num) => {
        deck.push({ id: `card-${idx++}`, shape, number: num });
      });
    }
  );

  // 5 wild WHOT 20 cards
  for (let i = 0; i < 5; i++) {
    deck.push({ id: `card-${idx++}`, shape: "whot", number: 20 });
  }

  return shuffleDeck(deck);
}

export function shuffleDeck(cards: WhotCardData[]): WhotCardData[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function drawFromMarket(
  market: WhotCardData[],
  discardPile: WhotCardData[],
  count: number
): {
  drawn: WhotCardData[];
  market: WhotCardData[];
  discardPile: WhotCardData[];
} {
  let currentMarket = [...market];
  let currentDiscard = [...discardPile];
  const drawn: WhotCardData[] = [];

  for (let i = 0; i < count; i++) {
    if (currentMarket.length === 0) {
      if (currentDiscard.length <= 1) break;
      const topCard = currentDiscard[currentDiscard.length - 1];
      const rest = currentDiscard.slice(0, -1);
      currentMarket = shuffleDeck(rest);
      currentDiscard = [topCard];
    }
    const card = currentMarket.pop();
    if (card) drawn.push(card);
  }

  return { drawn, market: currentMarket, discardPile: currentDiscard };
}

export function initWhotGame(
  participantsInput: (string | WhotGameParticipantInput)[],
  rules: WhotHouseRules
): WhotGameState {
  let deck = createWhotDeck();

  const players: WhotPlayer[] = participantsInput.map((entry, index) => {
    const hand = deck.slice(0, rules.startingHandSize);
    deck = deck.slice(rules.startingHandSize);

    if (typeof entry === "string") {
      return {
        id: `p-${index}`,
        seatIndex: index,
        name: entry,
        isHuman: true,
        hand,
      };
    }

    return {
      id: entry.id || `p-${index}`,
      seatIndex: typeof entry.seatIndex === "number" ? entry.seatIndex : index,
      name: entry.name,
      isHuman: true,
      hand,
    };
  });

  // Ensure first starter card is not a WHOT 20
  let firstCardIndex = deck.findIndex((c) => c.shape !== "whot");
  if (firstCardIndex === -1) firstCardIndex = 0;
  const [starterCard] = deck.splice(firstCardIndex, 1);

  const starterName = players[0]?.name ?? "Player 1";

  return {
    players,
    currentPlayerIndex: 0,
    market: deck,
    discardPile: starterCard ? [starterCard] : [],
    activeShape:
      starterCard && starterCard.shape !== "whot" ? starterCard.shape : "circle",
    pendingPenalty: { type: null, count: 0 },
    awaitingShapeChoice: false,
    statusMessage: starterCard
      ? `${starterName}'s turn. Match ${starterCard.shape.toUpperCase()} or ${starterCard.number}.`
      : `${starterName}'s turn.`,
    winner: null,
    rules,
  };
}

export function canPlayCard(card: WhotCardData, state: WhotGameState): boolean {
  if (state.winner || state.awaitingShapeChoice) return false;

  const topCard = state.discardPile[state.discardPile.length - 1];
  if (!topCard) return true;

  // Strict stacking: Pick Two only stacks on Pick Two; Pick Three only stacks on Pick Three
  if (state.pendingPenalty.type === "pickTwo") {
    return card.number === 2 && state.rules.pickTwo;
  }
  if (state.pendingPenalty.type === "pickThree") {
    return card.number === 5 && state.rules.pickThree;
  }

  // WHOT 20 can be played anytime when no penalty stack is active
  if (card.shape === "whot") return true;

  // Match active shape or top card number
  return card.shape === state.activeShape || card.number === topCard.number;
}

function nextIndex(current: number, total: number, step = 1): number {
  if (total <= 0) return 0;
  return (((current + step) % total) + total) % total;
}

export function playWhotCard(
  state: WhotGameState,
  playerId: string,
  cardId: string,
  chosenShape?: Exclude<CardShape, "whot">
): WhotGameState {
  if (state.winner || state.players.length === 0) return state;

  const player = state.players[state.currentPlayerIndex];
  if (!player || player.id !== playerId) return state;

  const cardIndex = player.hand.findIndex((c) => c.id === cardId);
  if (cardIndex === -1) return state;

  const card = player.hand[cardIndex];
  if (!canPlayCard(card, state)) return state;

  const updatedHand = player.hand.filter((c) => c.id !== cardId);
  const updatedPlayers = state.players.map((p, idx) =>
    idx === state.currentPlayerIndex ? { ...p, hand: updatedHand } : p
  );
  const updatedDiscard = [...state.discardPile, card];

  // Check win condition immediately when hand empties
  if (updatedHand.length === 0) {
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscard,
      activeShape:
        card.shape === "whot" ? chosenShape || state.activeShape : card.shape,
      pendingPenalty: { type: null, count: 0 },
      awaitingShapeChoice: false,
      winner: { ...player, hand: [] },
      statusMessage: `${player.name} wins!`,
    };
  }

  // Handle WHOT 20 shape selection
  if (card.shape === "whot") {
    if (!chosenShape) {
      return {
        ...state,
        players: updatedPlayers,
        discardPile: updatedDiscard,
        awaitingShapeChoice: true,
        statusMessage: `${player.name} played WHOT 20 — choose a shape.`,
      };
    }

    const nextPlayerIdx = nextIndex(
      state.currentPlayerIndex,
      state.players.length,
      1
    );
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscard,
      activeShape: chosenShape,
      awaitingShapeChoice: false,
      currentPlayerIndex: nextPlayerIdx,
      statusMessage: `${player.name} called ${chosenShape.toUpperCase()}. ${updatedPlayers[nextPlayerIdx].name}'s turn.`,
    };
  }

  let market = [...state.market];
  let discardPile = updatedDiscard;
  let nextPlayerIdx = nextIndex(
    state.currentPlayerIndex,
    state.players.length,
    1
  );
  let pendingPenalty = { ...state.pendingPenalty };
  let message = `${updatedPlayers[nextPlayerIdx].name}'s turn.`;

  // Special card actions
  if (card.number === 1 && state.rules.holdOn) {
    nextPlayerIdx = state.currentPlayerIndex;
    message = `HOLD ON! ${player.name} plays again.`;
  } else if (card.number === 8 && state.rules.suspension) {
    nextPlayerIdx = nextIndex(
      state.currentPlayerIndex,
      state.players.length,
      2
    );
    message = `SUSPENSION! Next player skipped. ${updatedPlayers[nextPlayerIdx].name}'s turn.`;
  } else if (card.number === 2 && state.rules.pickTwo) {
    const newCount =
      (pendingPenalty.type === "pickTwo" ? pendingPenalty.count : 0) + 2;
    pendingPenalty = { type: "pickTwo", count: newCount };
    message = `PICK TWO stacked to ${newCount}! ${updatedPlayers[nextPlayerIdx].name} must play a 2 or draw ${newCount}.`;
  } else if (card.number === 5 && state.rules.pickThree) {
    const newCount =
      (pendingPenalty.type === "pickThree" ? pendingPenalty.count : 0) + 3;
    pendingPenalty = { type: "pickThree", count: newCount };
    message = `PICK THREE stacked to ${newCount}! ${updatedPlayers[nextPlayerIdx].name} must play a 5 or draw ${newCount}.`;
  } else if (card.number === 14 && state.rules.generalMarket) {
    // Every other player draws 1 card; current player plays again
    for (let i = 0; i < updatedPlayers.length; i++) {
      if (i !== state.currentPlayerIndex) {
        const res = drawFromMarket(market, discardPile, 1);
        market = res.market;
        discardPile = res.discardPile;
        updatedPlayers[i] = {
          ...updatedPlayers[i],
          hand: [...updatedPlayers[i].hand, ...res.drawn],
        };
      }
    }
    nextPlayerIdx = state.currentPlayerIndex;
    message = `GENERAL MARKET! All opponents draw 1. ${player.name} plays again.`;
  }

  return {
    ...state,
    players: updatedPlayers,
    market,
    discardPile,
    activeShape: card.shape,
    pendingPenalty,
    awaitingShapeChoice: false,
    currentPlayerIndex: nextPlayerIdx,
    statusMessage: message,
  };
}

export function chooseWhotShape(
  state: WhotGameState,
  chosenShape: Exclude<CardShape, "whot">
): WhotGameState {
  if (!state.awaitingShapeChoice || state.players.length === 0) return state;
  const nextPlayerIdx = nextIndex(
    state.currentPlayerIndex,
    state.players.length,
    1
  );
  return {
    ...state,
    activeShape: chosenShape,
    awaitingShapeChoice: false,
    currentPlayerIndex: nextPlayerIdx,
    statusMessage: `${state.players[state.currentPlayerIndex].name} called ${chosenShape.toUpperCase()}. ${state.players[nextPlayerIdx].name}'s turn.`,
  };
}

export function drawWhotMarket(
  state: WhotGameState,
  playerId: string
): WhotGameState {
  if (state.winner || state.awaitingShapeChoice || state.players.length === 0)
    return state;

  const player = state.players[state.currentPlayerIndex];
  if (!player || player.id !== playerId) return state;

  const drawCount =
    state.pendingPenalty.count > 0 ? state.pendingPenalty.count : 1;
  const res = drawFromMarket(state.market, state.discardPile, drawCount);

  const updatedPlayers = state.players.map((p, idx) =>
    idx === state.currentPlayerIndex
      ? { ...p, hand: [...p.hand, ...res.drawn] }
      : p
  );

  const nextPlayerIdx = nextIndex(
    state.currentPlayerIndex,
    state.players.length,
    1
  );

  return {
    ...state,
    players: updatedPlayers,
    market: res.market,
    discardPile: res.discardPile,
    pendingPenalty: { type: null, count: 0 },
    currentPlayerIndex: nextPlayerIdx,
    statusMessage: `${player.name} drew ${res.drawn.length} card${res.drawn.length === 1 ? "" : "s"}. ${updatedPlayers[nextPlayerIdx].name}'s turn.`,
  };
}