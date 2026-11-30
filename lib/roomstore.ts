import { getSupabaseClient } from "@/lib/supabase";

export type RoomGameType = "whot" | "jackpot";

export interface RoomParticipant {
  id: string;
  name: string;
  seatIndex: number;
  isHost: boolean;
  joinedAt: string;
}

export interface GameRoom {
  code: string;
  gameType: RoomGameType;
  hostName: string;
  maxPlayers: number;
  jackpotMode?: "together" | "anywhere";
  participants: RoomParticipant[];
  gameState?: unknown;
  createdAt: string;
}

interface RoomRow {
  code: string;
  game_type: RoomGameType;
  host_name: string;
  max_players: number;
  jackpot_mode: "together" | "anywhere" | null;
  participants: RoomParticipant[] | null;
  game_state: unknown;
  updated_at?: string;
}

const STORAGE_KEY = "whot_club_rooms_v1";
const PLAYER_ID_KEY = "whot_club_player_id_v1";

export function getOrCreatePlayerId(): string {
  if (typeof window === "undefined") return "server-player";
  try {
    const existing = window.localStorage.getItem(PLAYER_ID_KEY);
    if (existing) return existing;

    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `player-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    window.localStorage.setItem(PLAYER_ID_KEY, generated);
    return generated;
  } catch {
    return `player-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function getMySeatIndex(
  room: GameRoom | null | undefined,
  playerId?: string
): number {
  if (!room || !Array.isArray(room.participants) || room.participants.length === 0) {
    return 0;
  }

  const activeId = playerId || getOrCreatePlayerId();
  const matchedById = room.participants.find((p) => p.id === activeId);
  if (matchedById) {
    return typeof matchedById.seatIndex === "number" ? matchedById.seatIndex : 0;
  }

  return 0;
}

function getNextSeatIndex(participants: RoomParticipant[], maxPlayers: number): number {
  const usedSeats = new Set(
    participants
      .map((p, idx) => (typeof p.seatIndex === "number" ? p.seatIndex : idx))
  );

  for (let seat = 0; seat < maxPlayers; seat++) {
    if (!usedSeats.has(seat)) {
      return seat;
    }
  }

  return participants.length;
}

function normalizeParticipants(
  raw: unknown,
  maxPlayers: number
): RoomParticipant[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => {
    const p = (item ?? {}) as Partial<RoomParticipant>;
    return {
      id: typeof p.id === "string" && p.id ? p.id : `player-${index}`,
      name: typeof p.name === "string" && p.name ? p.name : `Player ${index + 1}`,
      seatIndex: typeof p.seatIndex === "number" ? p.seatIndex : index,
      isHost: Boolean(p.isHost ?? index === 0),
      joinedAt:
        typeof p.joinedAt === "string" && p.joinedAt
          ? p.joinedAt
          : new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
    };
  }).slice(0, maxPlayers);
}

function readLocalRooms(): Record<string, GameRoom> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, GameRoom>) : {};
  } catch {
    return {};
  }
}

function writeLocalRoom(room: GameRoom): void {
  if (typeof window === "undefined") return;
  try {
    const rooms = readLocalRooms();
    rooms[room.code] = room;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rooms));
  } catch {
    // Ignore storage quota errors
  }
}

function rowToRoom(row: RoomRow): GameRoom {
  const maxPlayers = row.max_players ?? 4;
  return {
    code: row.code,
    gameType: row.game_type,
    hostName: row.host_name,
    maxPlayers,
    jackpotMode: row.jackpot_mode ?? undefined,
    participants: normalizeParticipants(row.participants, maxPlayers),
    gameState: row.game_state,
    createdAt: row.updated_at ?? new Date().toISOString(),
  };
}

function generateRoomCode(existing: Set<string>): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 6 }, () =>
      chars.charAt(Math.floor(Math.random() * chars.length))
    ).join("");
  } while (existing.has(code));
  return code;
}

export async function createGameRoom(params: {
  hostName: string;
  gameType: RoomGameType;
  maxPlayers: number;
  jackpotMode?: "together" | "anywhere";
}): Promise<GameRoom> {
  const supabase = getSupabaseClient();
  const localRooms = readLocalRooms();
  const existingCodes = new Set(Object.keys(localRooms));

  if (supabase) {
    const { data } = await supabase.from("rooms").select("code");
    (data ?? []).forEach((r) => existingCodes.add(r.code));
  }

  const code = generateRoomCode(existingCodes);
  const cleanHost = params.hostName.trim() || "Host";
  const playerId = getOrCreatePlayerId();

  const room: GameRoom = {
    code,
    gameType: params.gameType,
    hostName: cleanHost,
    maxPlayers: params.maxPlayers,
    jackpotMode: params.gameType === "jackpot" ? params.jackpotMode : undefined,
    participants: [
      {
        id: playerId,
        name: cleanHost,
        seatIndex: 0,
        isHost: true,
        joinedAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
    ],
    createdAt: new Date().toISOString(),
  };

  writeLocalRoom(room);

  if (supabase) {
    const { error } = await supabase.from("rooms").insert({
      code: room.code,
      game_type: room.gameType,
      host_name: room.hostName,
      max_players: room.maxPlayers,
      jackpot_mode: room.jackpotMode ?? null,
      participants: room.participants,
      game_state: null,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      console.error("Supabase createGameRoom error:", error.message);
    }
  }

  return room;
}

export async function getGameRoom(code: string): Promise<GameRoom | null> {
  const clean = code.trim().toUpperCase();
  if (!clean) return null;

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("rooms")
      .select("*")
      .eq("code", clean)
      .maybeSingle();

    if (!error && data) {
      const room = rowToRoom(data as RoomRow);
      writeLocalRoom(room);
      return room;
    }
  }

  return readLocalRooms()[clean] ?? null;
}

export async function joinGameRoom(
  code: string,
  playerName: string
): Promise<{ room?: GameRoom; error?: string }> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) {
    return { error: "Enter a 6-character room code." };
  }

  const room = await getGameRoom(cleanCode);
  if (!room) {
    return { error: "Room not found. Check the code or invite link." };
  }

  const cleanName = playerName.trim() || "Guest";
  const playerId = getOrCreatePlayerId();

  const existingIndex = room.participants.findIndex(
    (p) =>
      p.id === playerId ||
      p.name.toLowerCase() === cleanName.toLowerCase()
  );

  if (existingIndex !== -1) {
    const existingParticipant = room.participants[existingIndex];
    const updatedParticipants = room.participants.map((p, idx) =>
      idx === existingIndex
        ? {
            ...p,
            id: playerId,
            name: cleanName,
            seatIndex:
              typeof existingParticipant.seatIndex === "number"
                ? existingParticipant.seatIndex
                : idx,
          }
        : p
    );

    const updatedRoom: GameRoom = {
      ...room,
      participants: updatedParticipants,
      createdAt: new Date().toISOString(),
    };

    writeLocalRoom(updatedRoom);

    const supabase = getSupabaseClient();
    if (supabase) {
      const { error } = await supabase
        .from("rooms")
        .update({
          participants: updatedRoom.participants,
          updated_at: new Date().toISOString(),
        })
        .eq("code", cleanCode);

      if (error) {
        return { error: "Could not sync join to room. Try again." };
      }
    }

    return { room: updatedRoom };
  }

  if (room.participants.length >= room.maxPlayers) {
    return { error: "This room is already full." };
  }

  const seatIndex = getNextSeatIndex(room.participants, room.maxPlayers);

  const updatedParticipants: RoomParticipant[] = [
    ...room.participants,
    {
      id: playerId,
      name: cleanName,
      seatIndex,
      isHost: false,
      joinedAt: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    },
  ];

  const updatedRoom: GameRoom = {
    ...room,
    participants: updatedParticipants,
    createdAt: new Date().toISOString(),
  };

  writeLocalRoom(updatedRoom);

  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase
      .from("rooms")
      .update({
        participants: updatedRoom.participants,
        updated_at: new Date().toISOString(),
      })
      .eq("code", cleanCode);

    if (error) {
      return { error: "Could not sync join to room. Try again." };
    }
  }

  return { room: updatedRoom };
}

export async function updateRoomGameState(
  code: string,
  gameState: unknown
): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const existing = readLocalRooms()[cleanCode];
  if (existing) {
    writeLocalRoom({ ...existing, gameState });
  }

  const supabase = getSupabaseClient();
  if (!supabase) return;

  const { error } = await supabase
    .from("rooms")
    .update({
      game_state: gameState,
      updated_at: new Date().toISOString(),
    })
    .eq("code", cleanCode);

  if (error) {
    console.error("Supabase updateRoomGameState error:", error.message);
  }
}

export function subscribeToRoom(
  code: string,
  onRoomChange: (room: GameRoom) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  const supabase = getSupabaseClient();
  if (!supabase || !cleanCode) {
    return () => {};
  }

  const channel = supabase
    .channel(`room-${cleanCode}`)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "rooms",
        filter: `code=eq.${cleanCode}`,
      },
      (payload) => {
        if (payload.new) {
          const updated = rowToRoom(payload.new as RoomRow);
          writeLocalRoom(updated);
          onRoomChange(updated);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}