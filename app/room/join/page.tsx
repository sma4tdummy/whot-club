"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, LogIn, Users } from "lucide-react";
import {
  GameRoom,
  getGameRoom,
  joinGameRoom,
  subscribeToRoom,
} from "@/lib/roomstore";

function JoinRoomContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [roomCode, setRoomCode] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [previewRoom, setPreviewRoom] = useState<GameRoom | null>(null);
  const [joinedRoom, setJoinedRoom] = useState<GameRoom | null>(null);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    const queryCode = searchParams.get("code");
    if (!queryCode) return;
    const upper = queryCode
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    setRoomCode(upper);
    setError("");

    if (upper.length === 6) {
      getGameRoom(upper).then((found) => {
        setPreviewRoom(found);
      });
    } else {
      setPreviewRoom(null);
    }
  }, [searchParams]);

  const activeWatchCode = joinedRoom?.code || previewRoom?.code || null;

  useEffect(() => {
    if (!activeWatchCode) return;
    return subscribeToRoom(activeWatchCode, (updated) => {
      setJoinedRoom((prev) =>
        prev && prev.code === updated.code ? updated : prev
      );
      setPreviewRoom((prev) =>
        prev && prev.code === updated.code ? updated : prev
      );
    });
  }, [activeWatchCode]);

  const handleCodeChange = async (val: string) => {
    const clean = val.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    setRoomCode(clean);
    setError("");
    if (clean.length === 6) {
      const found = await getGameRoom(clean);
      setPreviewRoom(found);
    } else {
      setPreviewRoom(null);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoining(true);
    try {
      const res = await joinGameRoom(roomCode, playerName);
      if (res.error || !res.room) {
        setError(res.error || "Unable to join room.");
        return;
      }
      setJoinedRoom(res.room);
      setPreviewRoom(res.room);
      setError("");
    } finally {
      setJoining(false);
    }
  };

  if (joinedRoom) {
    const tablePath =
      joinedRoom.gameType === "whot"
        ? `/whot?room=${joinedRoom.code}`
        : `/jackpot?room=${joinedRoom.code}`;

    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            onClick={() => setJoinedRoom(null)}
            className="inline-flex items-center gap-2 font-bold text-[#1A1418] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> WHOT CLUB
          </Link>
          <span className="font-code rounded-full border border-[#1A1418] bg-[#F6D860] px-3 py-1 text-xs font-black">
            #{joinedRoom.code}
          </span>
        </div>

        <section className="rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 sm:p-8 wc-card-shadow">
          <h1 className="font-editorial text-3xl font-black text-[#1A1418]">
            You&apos;re In!
          </h1>
          <p className="mt-1 text-sm text-[#1A1418]/75">
            Hosted by <strong>{joinedRoom.hostName}</strong> •{" "}
            {joinedRoom.gameType.toUpperCase()}
          </p>

          <div className="mt-6">
            <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase">
              <Users className="h-4 w-4" /> Seated Players (
              {joinedRoom.participants.length}/{joinedRoom.maxPlayers})
            </span>

            <div className="mt-2.5 space-y-2">
              {joinedRoom.participants.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-[#1A1418] bg-[#F3ECE0] px-4 py-2.5 text-sm font-bold"
                >
                  <span>
                    {p.name}{" "}
                    <span className="text-xs font-normal text-[#1A1418]/65">
                      (Seat {(p.seatIndex ?? idx) + 1})
                    </span>
                  </span>
                  <span className="rounded-full bg-[#C8B6E2] px-2.5 py-0.5 text-[11px] font-black uppercase">
                    {p.isHost ? "Host" : "Player"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => router.push(tablePath)}
            className="wc-btn mt-8 w-full rounded-2xl bg-[#1E40AF] py-4 font-editorial text-2xl font-bold text-[#FBF7F0]"
          >
            Go to {joinedRoom.gameType === "whot" ? "WHOT" : "JACKPOT"} Table
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-bold text-[#1A1418] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> WHOT CLUB
        </Link>
      </div>

      <section className="rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 sm:p-8 wc-card-shadow">
        <div className="inline-block border-2 border-[#1A1418] bg-[#C8B6E2] px-4 py-1.5 wc-card-shadow">
          <h1 className="font-editorial text-3xl font-black text-[#1A1418]">
            Join Game
          </h1>
        </div>

        <form onSubmit={handleJoin} className="mt-6 space-y-5">
          {/* Room Code Input */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
              6-Character Room Code
            </label>
            <input
              type="text"
              maxLength={6}
              required
              autoComplete="off"
              value={roomCode}
              onChange={(e) => handleCodeChange(e.target.value)}
              placeholder="e.g. A7K9P2"
              className="font-code mt-2 w-full rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-4 py-3 text-xl font-black tracking-widest uppercase text-[#1A1418] focus:bg-[#FBF7F0] focus:outline-none"
            />
          </div>

          {/* Live Room Preview if found */}
          {previewRoom && (
            <div className="rounded-2xl border-2 border-[#1A1418] bg-[#F6D860] p-3.5 text-xs font-bold">
              Found{" "}
              <span className="uppercase underline">
                {previewRoom.gameType}
              </span>{" "}
              room hosted by <strong>{previewRoom.hostName}</strong> (
              {previewRoom.participants.length}/{previewRoom.maxPlayers}{" "}
              players)
            </div>
          )}

          {/* Player Name Input */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
              Your Name
            </label>
            <input
              type="text"
              required
              autoComplete="off"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Enter your display name"
              className="mt-2 w-full rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-4 py-3 text-sm font-bold text-[#1A1418] focus:bg-[#FBF7F0] focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-[#C81D3B] bg-[#F4C2C9] px-3.5 py-2 text-xs font-bold text-[#C81D3B]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={joining}
            className="wc-btn flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1A1418] py-4 font-editorial text-2xl font-bold text-[#FBF7F0] disabled:opacity-60"
          >
            <LogIn className="h-5 w-5" /> {joining ? "Joining..." : "Join Room"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function JoinRoomPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center font-bold">
          Loading room...
        </main>
      }
    >
      <JoinRoomContent />
    </Suspense>
  );
}