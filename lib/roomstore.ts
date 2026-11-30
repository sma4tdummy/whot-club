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
  updatedAt?: string;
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

const STORAGE_KEY = "whot_club_rooms_v2";
const PLAYER_ID_KEY = "whot_club_player_id_v1";
const ACTIVE_ROOM_SESSION_KEY = "whot_club_active_room_v1";
const MAX_CACHED_ROOMS = 8;
const POLL_INTERVAL_MS = 2500;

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

export function setActiveRoomCode(code: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (code) {
      window.sessionStorage.setItem(ACTIVE_ROOM_SESSION_KEY, code.trim().toUpperCase());
    } else {
      window.sessionStorage.removeItem(ACTIVE_ROOM_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getActiveRoomCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(ACTIVE_ROOM_SESSION_KEY);
  } catch {
    return null;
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
    participants.map((p, idx) =>
      typeof p.seatIndex === "number" ? p.seatIndex : idx
    )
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
  return raw
    .map((item, index) => {
      const p = (item ?? {}) as Partial<RoomParticipant>;
      return {
        id: typeof p.id === "string" && p.id ? p.id : `player-${index}`,
        name:
          typeof p.name === "string" && p.name.trim()
            ? p.name.trim()
            : `Player ${index + 1}`,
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
    })
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .slice(0, maxPlayers);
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

    // Keep cache small so stale rooms don't accumulate
    const entries = Object.entries(rooms);
    if (entries.length > MAX_CACHED_ROOMS) {
      entries.sort(([, a], [, b]) => {
        const tA = Date.parse(a.updatedAt ?? a.createdAt) || 0;
        const tB = Date.parse(b.updatedAt ?? b.createdAt) || 0;
        return tB - tA;
      });
      const trimmed: Record<string, GameRoom> = {};
      for (const [k, v] of entries.slice(0, MAX_CACHED_ROOMS)) {
        trimmed[k] = v;
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rooms));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCachedRoom(code: string): void {
  if (typeof window === "undefined") return;
  const clean = code.trim().toUpperCase();
  try {
    const rooms = readLocalRooms();
    if (clean in rooms) {
      delete rooms[clean];
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rooms));
    }
    if (getActiveRoomCode() === clean) {
      setActiveRoomCode(null);
    }
  } catch {
    // Ignore storage errors
  }
}

function rowToRoom(row: RoomRow): GameRoom {
  const maxPlayers = row.max_players ?? 4;
  const stamp = row.updated_at ?? new Date().toISOString();
  return {
    code: row.code,
    gameType: row.game_type,
    hostName: row.host_name,
    maxPlayers,
    jackpotMode: row.jackpot_mode ?? undefined,
    participants: normalizeParticipants(row.participants, maxPlayers),
    gameState: row.game_state,
    createdAt: stamp,
    updatedAt: stamp,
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

  const code = generateRoomCode(existingCodes);
  const cleanHost = params.hostName.trim() || "Host";
  const playerId = getOrCreatePlayerId();
  const nowIso = new Date().toISOString();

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
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeLocalRoom(room);
  setActiveRoomCode(room.code);

  if (supabase) {
    const { data, error } = await supabase
      .from("rooms")
      .insert({
        code: room.code,
        game_type: room.gameType,
        host_name: room.hostName,
        max_players: room.maxPlayers,
        jackpot_mode: room.jackpotMode ?? null,
        participants: room.participants,
        game_state: null,
        updated_at: nowIso,
      })
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("Supabase createGameRoom error:", error.message);
    } else if (data) {
      const synced = rowToRoom(data as RoomRow);
      writeLocalRoom(synced);
      return synced;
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
      setActiveRoomCode(room.code);
      return room;
    }

    // If Supabase explicitly has no row for this code, drop any stale local copy
    if (!error && !data) {
      clearCachedRoom(clean);
      return null;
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
  const nowIso = new Date().toISOString();

  const existingIndex = room.participants.findIndex(
    (p) =>
      p.id === playerId ||
      p.name.toLowerCase() === cleanName.toLowerCase()
  );

  let updatedParticipants: RoomParticipant[];

  if (existingIndex !== -1) {
    const existingParticipant = room.participants[existingIndex];
    updatedParticipants = room.participants.map((p, idx) =>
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
  } else {
    if (room.participants.length >= room.maxPlayers) {
      return { error: "This room is already full." };
    }

    const seatIndex = getNextSeatIndex(room.participants, room.maxPlayers);
    updatedParticipants = [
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
  }

  const normalized = normalizeParticipants(updatedParticipants, room.maxPlayers);
  const updatedRoom: GameRoom = {
    ...room,
    participants: normalized,
    updatedAt: nowIso,
  };

  writeLocalRoom(updatedRoom);
  setActiveRoomCode(cleanCode);

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("rooms")
      .update({
        participants: normalized,
        updated_at: nowIso,
      })
      .eq("code", cleanCode)
      .select("*")
      .maybeSingle();

    if (error) {
      return { error: "Could not sync join to room. Try again." };
    }

    if (data) {
      const synced = rowToRoom(data as RoomRow);
      writeLocalRoom(synced);
      return { room: synced };
    }
  }

  return { room: updatedRoom };
}

export async function updateRoomGameState(
  code: string,
  gameState: unknown
): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return;

  const nowIso = new Date().toISOString();
  const existing = readLocalRooms()[cleanCode];
  if (existing) {
    writeLocalRoom({ ...existing, gameState, updatedAt: nowIso });
  }

  const supabase = getSupabaseClient();
  if (!supabase) return;

  const { error } = await supabase
    .from("rooms")
    .update({
      game_state: gameState,
      updated_at: nowIso,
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
  if (!cleanCode) {
    return () => {};
  }

  let disposed = false;
  let lastUpdatedMs = Date.parse(readLocalRooms()[cleanCode]?.updatedAt ?? "") || 0;

  const emitIfNewer = (incoming: GameRoom) => {
    if (disposed) return;
    const incomingMs =
      Date.parse(incoming.updatedAt ?? incoming.createdAt) || Date.now();
    if (incomingMs >= lastUpdatedMs) {
      lastUpdatedMs = incomingMs;
      writeLocalRoom(incoming);
      onRoomChange(incoming);
    }
  };

  const channel = supabase
    ? supabase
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
              emitIfNewer(rowToRoom(payload.new as RoomRow));
            }
          }
        )
        .subscribe()
    : null;

  // Lightweight polling fallback when tab is visible in case Realtime replication is off
  const pollTimer =
    typeof window !== "undefined" && supabase
      ? window.setInterval(async () => {
          if (disposed || document.visibilityState !== "visible") return;
          const { data, error } = await supabase
            .from("rooms")
            .select("*")
            .eq("code", cleanCode)
            .maybeSingle();
          if (!error && data) {
            emitIfNewer(rowToRoom(data as RoomRow));
          }
        }, POLL_INTERVAL_MS)
      : null;

  return () => {
    disposed = true;
    if (pollTimer !== null && typeof window !== "undefined") {
      window.clearInterval(pollTimer);
    }
    if (supabase && channel) {
      void supabase.removeChannel(channel);
    }
  };
}