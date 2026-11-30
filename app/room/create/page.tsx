"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  Play,
  Users,
} from "lucide-react";
import { createGameRoom, GameRoom, RoomGameType } from "@/lib/roomstore";

export default function CreateRoomPage() {
  const router = useRouter();
  const [hostName, setHostName] = useState("Mariam");
  const [gameType, setGameType] = useState<RoomGameType>("whot");
  const [maxPlayers, setMaxPlayers] = useState<number>(4);
  const [jackpotMode, setJackpotMode] = useState<"together" | "anywhere">(
    "together"
  );

  const [creating, setCreating] = useState(false);
  const [createdRoom, setCreatedRoom] = useState<GameRoom | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleSelectGame = (type: RoomGameType) => {
    setGameType(type);
    setMaxPlayers(type === "jackpot" ? 4 : 4);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const room = await createGameRoom({
        hostName,
        gameType,
        maxPlayers,
        jackpotMode,
      });
      setCreatedRoom(room);
    } finally {
      setCreating(false);
    }
  };

  const inviteUrl =
    createdRoom && typeof window !== "undefined"
      ? `${window.location.origin}/room/join?code=${createdRoom.code}`
      : createdRoom
      ? `/room/join?code=${createdRoom.code}`
      : "";

  const copyText = (text: string, type: "code" | "link") => {
    navigator.clipboard?.writeText(text).catch(() => {});
    if (type === "code") {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1600);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1600);
    }
  };

  if (createdRoom) {
    const launchPath =
      createdRoom.gameType === "whot"
        ? `/whot?room=${createdRoom.code}`
        : `/jackpot?room=${createdRoom.code}`;

    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-bold text-[#1A1418] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> WHOT CLUB
          </Link>
          <span className="rounded-full border border-[#1A1418] bg-[#F6D860] px-3 py-1 text-xs font-black uppercase">
            {createdRoom.gameType} Lobby
          </span>
        </div>

        <section className="rounded-3xl border-2 border-[#1A1418] bg-[#FBF7F0] p-6 sm:p-8 wc-card-shadow">
          <h1 className="font-editorial text-3xl sm:text-4xl font-black text-[#1A1418]">
            Room Ready
          </h1>
          <p className="mt-1 text-sm text-[#1A1418]/75">
            Share the room code or invite link so friends can join your table.
          </p>

          {/* Room Code Box */}
          <div className="mt-6 rounded-2xl border-2 border-[#1A1418] bg-[#F4C2C9] p-4">
            <span className="block text-[11px] font-black uppercase tracking-wider text-[#1A1418]/80">
              Room Code
            </span>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <span className="font-code text-3xl font-black tracking-widest text-[#1A1418]">
                {createdRoom.code}
              </span>
              <button
                type="button"
                onClick={() => copyText(createdRoom.code, "code")}
                className="wc-btn inline-flex items-center gap-1.5 rounded-xl bg-[#FBF7F0] px-3.5 py-2 text-xs font-bold text-[#1A1418]"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-4 w-4 text-[#1E40AF]" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" /> Copy Code
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Invite Link Box */}
          <div className="mt-3 rounded-2xl border-2 border-[#1A1418] bg-[#F3ECE0] p-4">
            <span className="block text-[11px] font-black uppercase tracking-wider text-[#1A1418]/80">
              Invite Link
            </span>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="font-code truncate text-xs font-bold text-[#1A1418]">
                {inviteUrl}
              </span>
              <button
                type="button"
                onClick={() => copyText(inviteUrl, "link")}
                className="wc-btn shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#C8B6E2] px-3.5 py-2 text-xs font-bold text-[#1A1418]"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-4 w-4 text-[#1E40AF]" /> Copied
                  </>
                ) : (
                  <>
                    <Link2 className="h-4 w-4" /> Copy Link
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Seated Players */}
          <div className="mt-6">
            <div className="flex items-center justify-between text-xs font-black uppercase">
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-4 w-4" /> Players (
                {createdRoom.participants.length}/{createdRoom.maxPlayers})
              </span>
              <span>
                {createdRoom.gameType === "jackpot" && createdRoom.jackpotMode
                  ? `${createdRoom.jackpotMode} mode`
                  : "Standard table"}
              </span>
            </div>

            <div className="mt-2.5 space-y-2">
              {createdRoom.participants.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-[#1A1418] bg-[#F3ECE0] px-4 py-2.5 text-sm font-bold"
                >
                  <span>{p.name}</span>
                  <span className="rounded-full bg-[#F6D860] px-2.5 py-0.5 text-[11px] font-black uppercase">
                    {p.isHost ? "Host" : "Joined"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => router.push(launchPath)}
            className="wc-btn mt-8 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#C81D3B] py-4 font-editorial text-2xl font-bold text-[#FBF7F0]"
          >
            <Play className="h-5 w-5" /> Enter{" "}
            {createdRoom.gameType === "whot" ? "WHOT" : "JACKPOT"} Table
          </button>
        </section>
      </main>
    );
  }

  const playerOptions = gameType === "jackpot" ? [4, 6, 8, 10] : [2, 3, 4, 6];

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
        <div className="inline-block border-2 border-[#1A1418] bg-[#F4C2C9] px-4 py-1.5 wc-card-shadow">
          <h1 className="font-editorial text-3xl font-black text-[#1A1418]">
            Create Room
          </h1>
        </div>

        <form onSubmit={handleCreate} className="mt-6 space-y-6">
          {/* Host Display Name */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
              Your Name
            </label>
            <input
              type="text"
              required
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              placeholder="Enter your name"
              className="mt-2 w-full rounded-xl border-2 border-[#1A1418] bg-[#F3ECE0] px-4 py-3 text-sm font-bold text-[#1A1418] focus:bg-[#FBF7F0] focus:outline-none"
            />
          </div>

          {/* Choose Game */}
          <div>
            <span className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
              Select Game
            </span>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleSelectGame("whot")}
                className={`wc-btn rounded-2xl p-4 text-left ${
                  gameType === "whot"
                    ? "bg-[#C81D3B] text-[#FBF7F0]"
                    : "bg-[#F3ECE0] text-[#1A1418]"
                }`}
              >
                <p className="font-editorial text-xl font-black">WHOT</p>
                <p className="mt-1 text-xs opacity-85">2 to 6 players</p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectGame("jackpot")}
                className={`wc-btn rounded-2xl p-4 text-left ${
                  gameType === "jackpot"
                    ? "bg-[#1E40AF] text-[#FBF7F0]"
                    : "bg-[#F3ECE0] text-[#1A1418]"
                }`}
              >
                <p className="font-editorial text-xl font-black">JACKPOT</p>
                <p className="mt-1 text-xs opacity-85">
                  Even teams (4–10 players)
                </p>
              </button>
            </div>
          </div>

          {/* JACKPOT Together vs Anywhere Mode */}
          {gameType === "jackpot" && (
            <div>
              <span className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
                JACKPOT Mode
              </span>
              <div className="mt-2 grid grid-cols-2 gap-3">
                {(["together", "anywhere"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setJackpotMode(mode)}
                    className={`wc-btn rounded-xl py-3 text-sm font-black capitalize ${
                      jackpotMode === mode
                        ? "bg-[#F6D860] text-[#1A1418]"
                        : "bg-[#F3ECE0] text-[#1A1418]"
                    }`}
                  >
                    {mode} Mode
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Table Size */}
          <div>
            <span className="block text-xs font-black uppercase tracking-wider text-[#1A1418]">
              Table Size
            </span>
            <div className="mt-2 grid grid-cols-4 gap-3">
              {playerOptions.map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setMaxPlayers(count)}
                  className={`wc-btn rounded-xl py-3 text-center ${
                    maxPlayers === count
                      ? "bg-[#F6D860] text-[#1A1418]"
                      : "bg-[#F3ECE0] text-[#1A1418]"
                  }`}
                >
                  <span className="block font-editorial text-xl font-black">
                    {count}
                  </span>
                  <span className="text-[11px] font-bold">
                    {gameType === "jackpot" ? `${count / 2} Teams` : "Seats"}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="wc-btn w-full rounded-2xl bg-[#1A1418] py-4 font-editorial text-2xl font-bold text-[#FBF7F0] disabled:opacity-60"
          >
            {creating ? "Creating Room..." : "Generate Room & Link"}
          </button>
        </form>
      </section>
    </main>
  );
}