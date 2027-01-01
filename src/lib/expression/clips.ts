/**
 * Old film moments Bookworm can cut to, the way Weebo did: silent, before
 * 1910, public domain. The pictures live in public/clips/<id>.mp4 + .jpg and
 * are cut by docs/living-bubbles/clips.sh (sources: CLIPS.md, same folder).
 */
export interface Clip {
  /** Also the file name, and what the Director writes to choose it. */
  id: string;
  /** What is seen and what it says, for the Director's prompt. */
  says: string;
  film: string;
  /** Who made it, as the small credit shows it. */
  by: string;
  year: number;
  ms: number;
}

type Row = [id: string, says: string, ms: number];
const from = (film: string, by: string, year: number, rows: Row[]): Clip[] => rows.map(([id, says, ms]) => ({ id, says, film, by, year, ms }));

export const CLIPS: Clip[] = [
  ...from("The Big Swallow", "Williamson", 1901, [
    ["what", "giant mouth opens wide: WHAT?!", 1792],
    ["ha", "man bursts out laughing", 1833],
  ]),
  ...from("Humorous Phases of Funny Faces", "Blackton", 1906, [
    ["delight", "chalk couple break into grins: delighted", 2208],
  ]),
  ...from("The Dancing Pig", "Pathé", 1907, [
    ["embarrassed", "big pig covers itself: so embarrassed", 2792],
    ["happy-dance", "big pig dances with a girl: silly joy", 3000],
    ["yum", "pig licks its lips: delicious", 2417],
    ["mischief", "pig bares its teeth, gloating: mischief", 2917],
    ["all-ears", "pig flaps its ears: I'm listening", 1750],
  ]),
  ...from("Explosion of a Motor Car", "Hepworth", 1900, [
    ["that-broke", "motor car blows to bits: that broke", 2542],
  ]),
  ...from("The Man with the Rubber Head", "Méliès", 1901, [
    ["big-idea", "a head swells up: big idea growing", 3000],
    ["mind-blown", "swollen head bursts in smoke: mind blown", 2083],
    ["astonished", "wide eyes, mouth drops open: astonished", 1875],
  ]),
  ...from("The Four Troublesome Heads", "Méliès", 1898, [
    ["losing-my-head", "man takes his own head off: overwhelmed", 2833],
    ["ta-da", "catches his head, arms wide: ta-da!", 2000],
    ["fed-up", "swats noisy heads with banjo: fed up", 1875],
    ["thank-you", "man takes a deep bow: thank you", 1958],
    ["goodbye", "blows a kiss, walks away: goodbye", 2292],
    ["who-knows", "man shrugs, palms up: who knows?", 1583],
  ]),
  ...from("The Enchanted Drawing", "Blackton", 1900, [
    ["cheer-up", "drawn face turns to a grin: cheering up", 2708],
  ]),
  ...from("A Trip to the Moon", "Méliès", 1902, [
    ["bullseye", "rocket hits the moon's eye: bullseye, ouch", 3042],
  ]),
  ...from("Fred Ott's Sneeze", "Dickson", 1894, [
    ["achoo", "man with moustache sneezes: achoo", 1833],
  ]),
  ...from("The Kiss", "Heise", 1896, [
    ["kiss", "couple share a kiss: affection", 1917],
  ]),
  ...from("Annabelle Serpentine Dance", "Dickson", 1895, [
    ["celebrate", "dancer whirls bright silk wings: celebration", 2667],
  ]),
  ...from("The Great Train Robbery", "Porter", 1903, [
    ["say-that-again", "outlaw stares hard: say that again", 2708],
  ]),
];

const byId = new Map(CLIPS.map((c) => [c.id, c]));

/** The clip a model named, or null. Forgives case and spaces, not invention. */
export const clipById = (id: unknown): Clip | null =>
  typeof id === "string" ? byId.get(id.trim().toLowerCase().replace(/[\s_]+/g, "-")) ?? null : null;
