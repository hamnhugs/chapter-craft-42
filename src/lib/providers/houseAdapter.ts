// Background jobs on the house's free models. The "model" is the job's name:
// the function alone decides which model answers, and it is always a free one
// (supabase/functions/background-ask).
import { relayAdapter } from "./nvidiaAdapter";
import { ProviderError, type ChatProviderAdapter } from "./types";
import { WaitingError } from "@/lib/background/house";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? "https://ktzaysdkdkocqhewwtnn.supabase.co";

const relay = relayAdapter({
  id: "house",
  url: `${SUPABASE_URL}/functions/v1/background-ask`,
  signIn: "Please sign in again.",
  missing: "Background jobs are not switched on yet.",
  friendly: {}, // the function already speaks plainly
});

export const houseAdapter: ChatProviderAdapter = {
  id: "house",
  // Nothing in the background streams.
  // eslint-disable-next-line require-yield
  async *streamChat() { throw new ProviderError("house", "bad_request", null, "Background jobs do not stream."); },
  async completeChat(req) {
    try { return await relay.completeChat({ ...req, extraBody: undefined, apiKey: undefined }); }
    catch (e) {
      // 503 is "later", not "no".
      if (e instanceof ProviderError && e.status === 503) throw new WaitingError();
      throw e;
    }
  },
};
