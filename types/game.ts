export type CardShape = "circle" | "triangle" | "cross" | "square" | "star" | "whot";

export interface WhotCardData {
  id: string;
  shape: CardShape;
  number: number; // 1-14 for regular shapes, 20 for WHOT
}