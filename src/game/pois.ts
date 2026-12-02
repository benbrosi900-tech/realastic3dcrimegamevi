// Points of interest (banks, shops) registered by the city generator.
export type PoiType = 'bank' | 'shop' | 'jewelry' | 'carshop' | 'clothes' | 'gunshop' | 'pawn' | 'tower';

export interface Poi {
  id: string;
  type: PoiType;
  name: string;
  cityId: string;
  x: number; // entrance (on the street in front)
  z: number;
  y: number;
  bx: number; // building centre (for cutscene framing)
  bz: number;
  height: number;
  minCash: number;
  maxCash: number;
  roofY?: number; // towers: helipad height
}

export const POIS: Poi[] = [];

export interface SignDef {
  text: string;
  bg: string;
  fg: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

export const SIGNS: SignDef[] = [];

export const BANK_NAMES: Record<string, string> = {
  ls: 'Fleeca Bank',
  ss: 'Blaine County Savings',
  lc: 'Bank of Liberty',
  sd: 'Lemoyne National Bank',
  va: 'Valentine Bank',
  ar: 'Armadillo Bank',
};

export const SHOP_NAMES: Record<string, string[]> = {
  ls: ['24/7 Supermarket', "Rob's Liquor", 'LTD Gasoline', 'Limited Service', 'Ammu-Nation'],
  ss: ['24/7 Sandy Shores', 'Liquor Ace'],
  lc: ['Cluckin Bell', 'Burger Shot', 'Liberty Deli', 'Pay n Spray', 'Dollar Pills'],
  sd: ['General Store', 'Gunsmith', 'Trapper'],
  va: ['Valentine General', 'Saloon'],
  ar: ['Trading Post', 'Armadillo Saloon'],
};

export const POI_META: Record<PoiType, { icon: string; color: string; label: string }> = {
  bank: { icon: '$', color: '#1f9d55', label: 'Bank' },
  shop: { icon: '🛒', color: '#2f80ed', label: 'Store' },
  jewelry: { icon: '💎', color: '#a855f7', label: 'Jewelry store' },
  carshop: { icon: '🚗', color: '#f97316', label: 'Car shop' },
  clothes: { icon: '👕', color: '#ec4899', label: 'Clothes shop' },
  gunshop: { icon: '🔫', color: '#ef4444', label: 'Gun shop' },
  pawn: { icon: '💰', color: '#eab308', label: 'Car pawn shop' },
  tower: { icon: '🚁', color: '#06b6d4', label: 'Tower (helipad)' },
};
