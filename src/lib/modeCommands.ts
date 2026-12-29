// "Go hands-free", typed or dictated, without asking a model.
//
// Matched where the message is sent, for two reasons: it is instant and free,
// and the mic is opened by the very keypress or tap that sent it, which is the
// one moment every browser allows it. Only a WHOLE message counts; anything
// looser goes to the model, which has change_modes. The way OUT by voice is
// lib/handsFreeStop.ts, which this reuses.

import { isStopHandsFreeCommand } from "@/lib/handsFreeStop";
import type { Patience } from "@/lib/turnEnd";

export type ModeCommand = { handsFree: boolean } | { patience: Patience };

const FILLER = new RegExp(
  "\\b(?:please|hey|hi|ok|okay|alright|all right|so|now|right now|for now|thanks|thank you|counsel|bookworm|" +
  "can you|could you|would you|will you|can we|could we|i need you to|i want you to|i need to|i want to|i d like to|i would like to|" +
  "let s|lets|just|go ahead and|for me|again|back)\\b",
  "g",
);
const HANDS_FREE = "hands? ?free(?: mode| chat| conversation| session| listening)?";
const VOICE = "voice (?:mode|chat|conversation)";
const MODE = `(?:${HANDS_FREE}|${VOICE})`;
const GO = "(?:activate|start|begin|enter|enable|open|use|launch|resume|go(?: in)?(?: to|into)?|turn on|switch on|put on|(?:switch|change|move|swap|flip)(?: over)? (?:to|into|on)|(?:turn|put|switch) me (?:in|into|to|on))";
const THE = "(?:the |my |our )?";

const ON = [
  new RegExp(`^${GO} ${THE}${MODE}(?: on)?$`),
  new RegExp(`^(?:turn|switch|put) ${THE}${MODE} on$`),
  new RegExp(`^${THE}${MODE} on$`),
  /^hands? ?free(?: mode)?$/,
  /^start listening(?: to me)?$/,
];
const PACE = /^(?:(?:use|enable|activate|turn on|go|(?:switch|change|go|set it|set) (?:to|into)) )?(?:the )?(?:(quick|patient)(?: (?:pause|listening|waiting|patience|hands? ?free))? mode|(quick|normal|patient) (?:pauses?|listening|waiting|patience))$/;

/** `handsFreeOn`: with no session to end, "stop talking" is just a message. */
export function parseModeCommand(message: string, handsFreeOn: boolean): ModeCommand | null {
  const text = String(message || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!text || text.length > 80) return null;
  if (isStopHandsFreeCommand(text) || /^(?:switch|get|come|go|take me) out of (?:the )?hands? ?free(?: mode)?$/.test(text.replace(FILLER, " ").replace(/\s+/g, " ").trim())) {
    return handsFreeOn || /hands? ?free|voice mode/.test(text) ? { handsFree: false } : null;
  }
  const core = text.replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (ON.some((re) => re.test(core))) return { handsFree: true };
  const pace = PACE.exec(core);
  return pace ? { patience: (pace[1] || pace[2]) as Patience } : null;
}
