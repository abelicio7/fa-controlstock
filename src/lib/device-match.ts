import type { ExtractedLabelResult } from "@/lib/vision";

export type MatchableUnit = {
  id: string;
  variantId: string;
  unitCode: string;
  imei: string | null;
  serialNumber: string | null;
};

export type MatchableVariant = {
  id: string;
  productName: string;
  variantName: string;
  sku: string;
};

export type MatchableConsignmentItem = {
  deliveryItemId: string;
  resellerId: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  unitId: string | null;
  unitCode: string | null;
  imei: string | null;
  serialNumber: string | null;
};

function normalizeToken(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function normalizeDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

/** Extracts ordered non-empty identifier candidates (IMEI, Serial, UnitCode) from AI results. */
export function extractIdentifierCandidates(results: ExtractedLabelResult[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (val: string | null | undefined) => {
    const trimmed = val?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };

  for (const res of results) {
    for (const unit of res.units) {
      push(unit.imei);
      push(unit.imei2);
      push(unit.serialNumber);
      push(unit.unitCode);
    }
  }

  return out;
}

function matchesAnyCandidate(
  candidates: string[],
  fields: Array<string | null | undefined>,
): boolean {
  const normalizedFields = fields.map(normalizeToken).filter(Boolean);
  const digitFields = fields.map(normalizeDigits).filter((d) => d.length >= 8);

  for (const rawCandidate of candidates) {
    const cand = normalizeToken(rawCandidate);
    if (!cand) continue;
    if (normalizedFields.some((f) => f === cand)) {
      return true;
    }
    const candDigits = normalizeDigits(rawCandidate);
    if (candDigits.length >= 8 && digitFields.some((df) => df === candDigits)) {
      return true;
    }
  }

  return false;
}

/** Finds an available physical unit matching any extracted IMEI, Serial Number, or Unit Code. */
export function findMatchingAvailableUnit<T extends MatchableUnit>(
  candidates: string[],
  units: T[],
): T | null {
  if (candidates.length === 0) return null;
  return (
    units.find((u) => matchesAnyCandidate(candidates, [u.imei, u.serialNumber, u.unitCode])) ?? null
  );
}

/** Finds an open consignment item matching any extracted IMEI, Serial Number, or Unit Code. */
export function findMatchingConsignmentItem<T extends MatchableConsignmentItem>(
  candidates: string[],
  items: T[],
  preferredResellerId?: string,
): T | null {
  if (candidates.length === 0) return null;
  if (preferredResellerId) {
    const sameReseller = items.find(
      (i) =>
        i.resellerId === preferredResellerId &&
        matchesAnyCandidate(candidates, [i.imei, i.serialNumber, i.unitCode]),
    );
    if (sameReseller) return sameReseller;
  }
  return (
    items.find((i) => matchesAnyCandidate(candidates, [i.imei, i.serialNumber, i.unitCode])) ??
    null
  );
}

/** Fallback variant matcher using SKU suggestion or product/color/storage text from label. */
export function findMatchingVariantFallback<T extends MatchableVariant>(
  results: ExtractedLabelResult[],
  variants: T[],
): T | null {
  for (const res of results) {
    const skuTarget = normalizeToken(res.skuSuggestion);
    if (skuTarget) {
      const exactSku = variants.find((v) => normalizeToken(v.sku) === skuTarget);
      if (exactSku) return exactSku;
    }

    const terms = [res.productName, res.storage, res.color]
      .map(normalizeToken)
      .filter((t) => t.length >= 2);
    if (terms.length === 0) continue;

    let best: T | null = null;
    let bestScore = 0;
    for (const variant of variants) {
      const haystack = `${variant.productName} ${variant.variantName} ${variant.sku}`.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (haystack.includes(term)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = variant;
      }
    }
    if (best && bestScore > 0) {
      return best;
    }
  }
  return null;
}
