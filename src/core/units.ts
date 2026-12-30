import type { Unit } from './models';
import { formatINR, type Paise } from './money';

export type BaseUnitKind = 'weight_g' | 'volume_ml' | 'count_pc' | 'pack';

export interface NormalizedQuantity {
  kind: BaseUnitKind;
  amount: number;
}

export function normalizePackQuantity(
  size: number | undefined,
  unit: Unit | undefined,
): NormalizedQuantity | null {
  if (size === undefined || !Number.isFinite(size) || size <= 0 || !unit) {
    return null;
  }
  switch (unit) {
    case 'g':
      return { kind: 'weight_g', amount: size };
    case 'kg':
      return { kind: 'weight_g', amount: size * 1000 };
    case 'ml':
      return { kind: 'volume_ml', amount: size };
    case 'l':
      return { kind: 'volume_ml', amount: size * 1000 };
    case 'pc':
      return { kind: 'count_pc', amount: size };
    case 'dozen':
      return { kind: 'count_pc', amount: size * 12 };
    case 'pack':
      return { kind: 'pack', amount: size };
  }
}

export function arePackSizesEquivalent(
  aSize: number | undefined,
  aUnit: Unit | undefined,
  bSize: number | undefined,
  bUnit: Unit | undefined,
): boolean {
  const normA = normalizePackQuantity(aSize, aUnit);
  const normB = normalizePackQuantity(bSize, bUnit);
  if (!normA || !normB) {
    return false;
  }
  if (normA.kind !== normB.kind) {
    return false;
  }
  return Math.abs(normA.amount - normB.amount) < 0.001;
}

export interface UnitPrice {
  perAmountPaise: Paise;
  basisLabel: '100 g' | '100 ml' | 'pc' | 'pack';
  label: string;
}

/**
 * Computes unit price per 100 g, 100 ml, or piece (FR-38).
 */
export function computeUnitPrice(
  pricePaise: Paise,
  packSize: number | undefined,
  unit: Unit | undefined,
): UnitPrice | null {
  const normalized = normalizePackQuantity(packSize, unit);
  if (!normalized || normalized.amount <= 0) {
    return null;
  }

  let perAmountPaise: number;
  let basisLabel: UnitPrice['basisLabel'];

  switch (normalized.kind) {
    case 'weight_g':
      perAmountPaise = Math.round((pricePaise / normalized.amount) * 100);
      basisLabel = '100 g';
      break;
    case 'volume_ml':
      perAmountPaise = Math.round((pricePaise / normalized.amount) * 100);
      basisLabel = '100 ml';
      break;
    case 'count_pc':
      perAmountPaise = Math.round(pricePaise / normalized.amount);
      basisLabel = 'pc';
      break;
    case 'pack':
      perAmountPaise = Math.round(pricePaise / normalized.amount);
      basisLabel = 'pack';
      break;
  }

  return {
    perAmountPaise,
    basisLabel,
    label: `${formatINR(perAmountPaise)} / ${basisLabel}`,
  };
}

export function formatPackSize(
  packSize: number | undefined,
  unit: Unit | undefined,
): string | null {
  if (packSize === undefined || !unit) {
    return null;
  }
  const cleanSize = Number.isInteger(packSize) ? String(packSize) : packSize.toString();
  if (unit === 'l') {
    return `${cleanSize} L`;
  }
  if (unit === 'dozen') {
    return cleanSize === '1' ? '1 dozen' : `${cleanSize} dozen`;
  }
  if (unit === 'pc') {
    return cleanSize === '1' ? '1 pc' : `${cleanSize} pcs`;
  }
  if (unit === 'pack') {
    return cleanSize === '1' ? '1 pack' : `${cleanSize} packs`;
  }
  return `${cleanSize} ${unit}`;
}

function formatRoundedNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toString();
}

/**
 * Formats total delivered quantity across `quantity` packs (e.g. 280 g × 3 → "840 g",
 * 500 g × 2 → "1 kg", 500 ml × 3 → "1.5 L", 6 pcs × 2 → "12 pcs").
 */
export function formatTotalQuantity(
  packSize: number | undefined,
  unit: Unit | undefined,
  quantity: number,
): string | null {
  if (packSize === undefined || !unit || !Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }
  const total = packSize * quantity;
  if (unit === 'g' && total >= 1000) {
    return `${formatRoundedNumber(total / 1000)} kg`;
  }
  if (unit === 'ml' && total >= 1000) {
    return `${formatRoundedNumber(total / 1000)} L`;
  }
  return formatPackSize(total, unit);
}
