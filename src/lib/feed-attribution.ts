/**
 * Which of Kalo's animal groups a finished feed is made for. Kalo currently
 * has two groups: the Trust Bovan Browns layer flock and the cows. Feed is
 * attributed by feed type, using the feed's name. When new animal types are
 * added, extend this list (or later move it onto the feed item itself).
 */
export const BOVAN_BROWNS = "Trust Bovans Browns";
export const COWS = "Cows";

const RULES: { group: string; words: RegExp }[] = [
  { group: BOVAN_BROWNS, words: /(chicken|pullet|layer|broiler|starter|chick)/i },
  { group: COWS, words: /(cow|cattle|calf|calves|dairy|milking)/i },
];

/** The animal group a feed is for, or null if its name doesn't say. */
export function animalGroupForFeed(feedName: string): string | null {
  for (const rule of RULES) {
    if (rule.words.test(feedName)) return rule.group;
  }
  return null;
}

/**
 * The accounting income category a feed sale is booked under. These match the
 * categories already set up in Accounting. Returns null when no category fits,
 * in which case the sale is booked uncategorised.
 */
export function salesCategoryNameForFeed(feedName: string): string | null {
  if (/fatten/i.test(feedName)) return "Fattening feed sales";
  const group = animalGroupForFeed(feedName);
  if (group === COWS) return "Milking cow feed sales";
  if (group === BOVAN_BROWNS) return "Layers chicken feed sales";
  return null;
}
