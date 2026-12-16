import { randomInt } from "node:crypto";

/** Short, everyday words that are hard to mishear on a phone call. */
const WORDS = [
  "Amber",
  "Apple",
  "Banyan",
  "Basil",
  "Beach",
  "Bright",
  "Cedar",
  "Chalk",
  "Cloud",
  "Coral",
  "Daisy",
  "Delta",
  "Eagle",
  "Ember",
  "Fern",
  "Field",
  "Flute",
  "Forest",
  "Garden",
  "Ginger",
  "Harbor",
  "Hazel",
  "Indigo",
  "Island",
  "Jasmine",
  "Kite",
  "Lemon",
  "Lotus",
  "Mango",
  "Maple",
  "Meadow",
  "Mint",
  "Monsoon",
  "Nectar",
  "Ocean",
  "Olive",
  "Orbit",
  "Pearl",
  "Pebble",
  "Pepper",
  "Planet",
  "Quartz",
  "Rain",
  "River",
  "Saffron",
  "Sail",
  "Silver",
  "Sky",
  "Spark",
  "Spice",
  "Stone",
  "Summer",
  "Tiger",
  "Tulip",
  "Valley",
  "Velvet",
  "Violet",
  "Willow",
  "Winter",
  "Zephyr",
];

/**
 * A temporary password to read out or send: three words and three digits
 * ("MangoRiverKite-482"). Meets the password rule; the person chooses their
 * own at the next sign-in, and password sign-in locks after five misses.
 */
export function temporaryPassword() {
  const w = () => WORDS[randomInt(0, WORDS.length)];
  return `${w()}${w()}${w()}-${String(randomInt(0, 1000)).padStart(3, "0")}`;
}
