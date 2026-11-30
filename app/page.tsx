"use client";

import React from "react";
import Link from "next/link";
import WhotCard from "@/components/cards/WhotCard";
import { WhotCardData } from "@/types/game";
import { setActiveRoomCode } from "@/lib/roomstore";

const SHOWCASE_CARDS: WhotCardData[] = [
  { id: "c1", shape: "circle", number: 1 },
  { id: "c2", shape: "triangle", number: 2 },
  { id: "c3", shape: "star", number: 5 },
  { id: "c4", shape: "whot", number: 20 },
];

export default function HomePage() {
  const clearSoloRoomSession = () => {
    setActiveRoomCode(null);
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center px-5 py-12">
      <header className="mb-10 text-center">
        <div className="inline-block border-2 border-[#1A1418] bg-[#F6D860] px-6 py-3 wc-card-shadow">
          <h1 className="font-editorial text-4xl sm:text-6xl font-black tracking-tight text-[#1A1418]">
            WHOT CLUB
          </h1>
        </div>
      </header>

      <section
        aria-label="WHOT CLUB Cards"
        className="mb-12 flex items-center justify-center gap-2 sm:gap-4"
      >
        {SHOWCASE_CARDS.map((card, index) => (
          <div
            key={card.id}
            className="transition-transform"
            style={{
              transform: `rotate(${(index - 1.5) * 4}deg)`,
            }}
          >
            <WhotCard card={card} size="md" disabled />
          </div>
        ))}
      </section>

      <nav className="grid w-full max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          href="/whot"
          onClick={clearSoloRoomSession}
          className="wc-btn flex items-center justify-center rounded-2xl bg-[#C81D3B] px-6 py-5 font-editorial text-2xl font-bold text-[#FBF7F0]"
        >
          WHOT
        </Link>

        <Link
          href="/jackpot"
          onClick={clearSoloRoomSession}
          className="wc-btn flex items-center justify-center rounded-2xl bg-[#1E40AF] px-6 py-5 font-editorial text-2xl font-bold text-[#FBF7F0]"
        >
          JACKPOT
        </Link>

        <Link
          href="/room/create"
          className="wc-btn flex items-center justify-center rounded-2xl bg-[#F4C2C9] px-6 py-4 text-lg font-bold text-[#1A1418]"
        >
          Create Room
        </Link>

        <Link
          href="/room/join"
          className="wc-btn flex items-center justify-center rounded-2xl bg-[#C8B6E2] px-6 py-4 text-lg font-bold text-[#1A1418]"
        >
          Join Game
        </Link>
      </nav>
    </main>
  );
}