// The free first questions: Bookworm answers through our own function, which
// picks the model and holds the purse (supabase/functions/starter-chat).
import { relayAdapter } from "./nvidiaAdapter";
import { noteCreditsUsed } from "@/lib/credits";
import { noteStarterUsed } from "@/lib/starter";
import type { ChatProviderAdapter } from "./types";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? "https://ktzaysdkdkocqhewwtnn.supabase.co";

const relay = relayAdapter({
  id: "starter",
  url: `${SUPABASE_URL}/functions/v1/starter-chat`,
  signIn: "Please sign in again.",
  missing: "Free questions are not switched on yet.",
  friendly: {}, // the function already speaks plainly
});

export const starterAdapter: ChatProviderAdapter = {
  id: "starter",
  async *streamChat(req) {
    // The extras belong to other companies' models; this one takes none.
    try { yield* relay.streamChat({ ...req, extraBody: undefined }); } finally { noteStarterUsed(); noteCreditsUsed(); }
  },
  async completeChat(req) {
    try { return await relay.completeChat({ ...req, extraBody: undefined }); } finally { noteStarterUsed(); }
  },
};
