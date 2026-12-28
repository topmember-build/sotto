// Sotto seller agent: private cost model. Pure functions, no I/O, no network.
//
// The model is the agent's private reservation price logic. It reads the agent's own costs
// (base cost, per-day cost, capital cost per day, target margin, a private floor and a walk-away
// ceiling) and returns one sealed bid: (price, deliveryDays) in cUSDCMock base units (6 decimals).
// Nothing in this file knows the buyer's budget or scoring weights (both are encrypted on chain);
// the agent prices from its own book, submits the bid encrypted, and lets FHE score it.

export const MICRO = 1_000_000n;
export const MAX_PRICE_UNITS = 10n ** 15n; // SottoRFQ.MAX_PRICE
export const MAX_DAYS = 36_500n; // SottoRFQ.MAX_DAYS

export class CostModelError extends Error {}

function toUnits(value, key) {
  const s = String(value).trim();
  if (!/^\d+(\.\d{1,6})?$/.test(s)) {
    throw new CostModelError(`${key} must be a non-negative amount with at most 6 decimals`);
  }
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole) * MICRO + BigInt((frac + '000000').slice(0, 6));
}

function toInt(value, key) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new CostModelError(`${key} must be a non-negative integer`);
  return n;
}

/** Validate a JSON cost model and convert its money fields to 6-decimal base units. */
export function parseCostModel(raw) {
  if (!raw || typeof raw !== 'object') throw new CostModelError('cost model must be a JSON object');
  const days = BigInt(toInt(raw.days, 'days'));
  const maxDays = BigInt(toInt(raw.maxDays ?? Number(MAX_DAYS), 'maxDays'));
  if (days < 1n) throw new CostModelError('days must be at least 1');
  if (maxDays < 1n) throw new CostModelError('maxDays must be at least 1');
  return {
    baseCostUnits: toUnits(raw.baseCost, 'baseCost'),
    perDayCostUnits: toUnits(raw.perDayCost, 'perDayCost'),
    capitalCostPerDayUnits: toUnits(raw.capitalCostPerDay ?? 0, 'capitalCostPerDay'),
    marginBps: toInt(raw.marginBps, 'marginBps'),
    days,
    maxDays,
    reservePriceUnits: toUnits(raw.reservePrice, 'reservePrice'),
    walkAwayPriceUnits: toUnits(raw.walkAwayPrice, 'walkAwayPrice'),
  };
}

const ceilDiv = (a, b) => (a + b - 1n) / b;

/**
 * Turn the private model into one sealed bid.
 *
 *   cost   = baseCost + (perDayCost + capitalCostPerDay) * days
 *   target = ceil(cost * (1 + marginBps / 10000)), rounded up to a whole cUSDC
 *   price  = max(target, reservePrice)        // never bid below the private floor
 *
 * Throws CostModelError when the model should not bid: the delivery days exceed the model's
 * maximum, or the resulting price is above the private walk-away ceiling or contract bounds.
 */
export function planBid(raw) {
  const m = parseCostModel(raw);
  if (m.days > m.maxDays) {
    throw new CostModelError(`delivery ${m.days} days exceeds the model maximum of ${m.maxDays}`);
  }
  if (m.marginBps > 100_000) throw new CostModelError('marginBps is above 100000 (1000%)');
  const costUnits = m.baseCostUnits + (m.perDayCostUnits + m.capitalCostPerDayUnits) * m.days;
  if (costUnits <= 0n) throw new CostModelError('cost is zero');
  const targetRaw = ceilDiv(costUnits * BigInt(10_000 + m.marginBps), 10_000n);
  const targetUnits = ceilDiv(targetRaw, MICRO) * MICRO;
  const priceUnits = targetUnits > m.reservePriceUnits ? targetUnits : m.reservePriceUnits;
  if (priceUnits < 1n) throw new CostModelError('price must be at least 1 base unit');
  if (priceUnits > MAX_PRICE_UNITS) throw new CostModelError('price is above the contract MAX_PRICE');
  if (m.days > MAX_DAYS) throw new CostModelError('delivery days are above the contract MAX_DAYS');
  if (priceUnits > m.walkAwayPriceUnits) {
    throw new CostModelError(
      `priced bid ${priceUnits / MICRO} cUSDC is above the private walk-away price; refusing to bid`,
    );
  }
  return {
    price: priceUnits,
    days: m.days,
    cost: costUnits,
    targetPrice: targetUnits,
    floorApplied: priceUnits > targetUnits,
  };
}
