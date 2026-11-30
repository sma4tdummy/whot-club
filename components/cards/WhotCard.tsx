"use client";

import React from "react";
import { CardShape, WhotCardData } from "@/types/game";

interface WhotCardProps {
  card?: WhotCardData;
  faceDown?: boolean;
  selected?: boolean;
  disabled?: boolean;
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
}

const SHAPE_ACCENT: Record<CardShape, string> = {
  circle: "#C81D3B",   // Cherry Red
  triangle: "#1E40AF", // Cobalt Blue
  cross: "#5A142A",    // Deep Burgundy
  square: "#1A1418",   // Espresso Ink
  star: "#B45309",     // Warm Ochre / Butter contrast
  whot: "#5A142A",     // Deep Burgundy
};

function ShapeGlyph({ shape, className }: { shape: CardShape; className?: string }) {
  const fill = SHAPE_ACCENT[shape];

  switch (shape) {
    case "circle":
      return (
        <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
          <circle cx="50" cy="50" r="38" fill={fill} />
          <circle cx="50" cy="50" r="18" fill="#FBF7F0" />
        </svg>
      );
    case "triangle":
      return (
        <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
          <polygon points="50,12 90,86 10,86" fill={fill} />
        </svg>
      );
    case "cross":
      return (
        <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
          <path
            d="M36 12 H64 V36 H88 V64 H64 V88 H36 V64 H12 V36 H36 Z"
            fill={fill}
          />
        </svg>
      );
    case "square":
      return (
        <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
          <rect x="16" y="16" width="68" height="68" fill={fill} />
          <rect x="34" y="34" width="32" height="32" fill="#F6D860" />
        </svg>
      );
    case "star":
      return (
        <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
          <polygon
            points="50,8 62,36 93,38 69,58 77,88 50,71 23,88 31,58 7,38 38,36"
            fill={fill}
          />
        </svg>
      );
    case "whot":
      return (
        <div className="flex flex-col items-center justify-center leading-none">
          <span className="font-editorial text-[11px] sm:text-xs font-black tracking-widest uppercase text-[#5A142A]">
            WHOT
          </span>
          <span className="mt-1 h-1.5 w-6 bg-[#C81D3B]" />
        </div>
      );
  }
}

export default function WhotCard({
  card,
  faceDown = false,
  selected = false,
  disabled = false,
  size = "md",
  onClick,
}: WhotCardProps) {
  const sizeClasses = {
    sm: "w-14 sm:w-16",
    md: "w-20 sm:w-24 md:w-28",
    lg: "w-24 sm:w-28 md:w-32",
  }[size];

  if (faceDown || !card) {
    return (
      <div
        className={`${sizeClasses} aspect-[5/7] shrink-0 rounded-xl border-2 border-[#1A1418] bg-[#5A142A] p-1.5 wc-card-shadow select-none`}
        aria-label="Face down card"
      >
        <div className="flex h-full w-full flex-col items-center justify-center rounded-lg border border-[#F4C2C9]/50 bg-[#5A142A]">
          <span className="font-editorial text-[9px] sm:text-[11px] font-bold tracking-widest text-[#FBF7F0] uppercase">
            WHOT
          </span>
          <span className="mt-0.5 font-editorial text-[8px] sm:text-[10px] italic text-[#F6D860]">
            CLUB
          </span>
        </div>
      </div>
    );
  }

  const accent = SHAPE_ACCENT[card.shape];
  const showNumber = card.number > 0;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative ${sizeClasses} aspect-[5/7] shrink-0 rounded-xl border-2 border-[#1A1418] bg-[#FBF7F0] p-1.5 sm:p-2 text-left wc-card-shadow transition-transform duration-150 select-none ${
        selected ? "-translate-y-3 ring-2 ring-[#C81D3B]" : ""
      } ${
        disabled
          ? "cursor-default opacity-95"
          : "cursor-pointer hover:-translate-y-2 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
      }`}
    >
      <div className="flex h-full w-full flex-col justify-between rounded-lg border border-[#1A1418]/15 px-1.5 py-1">
        <div className="flex items-center justify-between leading-none">
          {showNumber ? (
            <span
              className="font-editorial text-xs sm:text-sm md:text-base font-black"
              style={{ color: accent }}
            >
              {card.number}
            </span>
          ) : (
            <span />
          )}
          <ShapeGlyph shape={card.shape} className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
        </div>

        <div className="my-auto flex items-center justify-center py-0.5">
          <ShapeGlyph shape={card.shape} className="h-7 w-7 sm:h-9 sm:w-9 md:h-10 md:w-10" />
        </div>

        <div className="flex rotate-180 items-center justify-between leading-none">
          {showNumber ? (
            <span
              className="font-editorial text-xs sm:text-sm md:text-base font-black"
              style={{ color: accent }}
            >
              {card.number}
            </span>
          ) : (
            <span />
          )}
          <ShapeGlyph shape={card.shape} className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
        </div>
      </div>
    </button>
  );
}