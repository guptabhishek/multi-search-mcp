export interface WeightedItem {
  name: string;
  weight: number;
}

export class SmoothWeightedPicker {
  private readonly currentWeights = new Map<string, number>();

  pick<T extends WeightedItem>(items: readonly T[]): T {
    const eligible = items.filter((i) => i.weight > 0);
    if (eligible.length === 0) {
      throw new Error('SmoothWeightedPicker.pick: no items with weight > 0');
    }
    let total = 0;
    for (const i of eligible) total += i.weight;
    let best: T | undefined;
    let bestWeight = -Infinity;
    for (const item of eligible) {
      const next = (this.currentWeights.get(item.name) ?? 0) + item.weight;
      this.currentWeights.set(item.name, next);
      if (next > bestWeight) {
        bestWeight = next;
        best = item;
      }
    }
    // best is defined because eligible is non-empty
    this.currentWeights.set(best!.name, bestWeight - total);
    return best!;
  }
}

export function pickWeightedRandom<T extends WeightedItem>(
  items: readonly T[],
  rng: () => number = Math.random,
): T {
  const eligible = items.filter((i) => i.weight > 0);
  if (eligible.length === 0) {
    throw new Error('pickWeightedRandom: no items with weight > 0');
  }
  let total = 0;
  for (const i of eligible) total += i.weight;
  let r = rng() * total;
  for (const item of eligible) {
    r -= item.weight;
    if (r < 0) return item;
  }
  return eligible[eligible.length - 1];
}
