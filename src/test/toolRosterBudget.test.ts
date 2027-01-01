import { describe, it, expect } from "vitest";
import { CHAT_TOOL_DEFINITIONS } from "@/lib/chatTools";

/**
 * A budget, not a limit — and deliberately a failing test rather than a lint.
 *
 * Tool-selection accuracy is measured to degrade once a roster passes roughly
 * 30-50 tools (Anthropic's tool-search documentation states the threshold
 * outright; RAG-MCP, arXiv:2505.03275, measures selection collapsing as a pool
 * grows past ~100). This app is already past that, which is a genuine second
 * cause of "the AI won't use its tools" — independent of every gate.
 *
 * Deleting tools is NOT the fix: the chance-corrected end-to-end measurement
 * (arXiv:2605.24660) found adaptive shortlisting LOST to a fixed roster,
 * 71.7% against 73.3%, because presentation rate fell faster than selection
 * accuracy rose. And the vendor answer — keeping every tool in the request
 * with deferred loading plus a searchable catalog — is not available on
 * OpenRouter, Gemini or NVIDIA's OpenAI-compatible surfaces.
 *
 * So the honest control is this: growth must be a decision somebody makes on
 * purpose. Adding a tool means editing the number below and accepting that
 * every other tool got slightly harder to select. The two levers that DO work
 * without a provider feature are consolidating sibling tools into one verb and
 * rewriting descriptions — both of which are cheaper to reach for when the
 * build makes the cost visible.
 *
 * Self-built Foundry tools deliberately do NOT count: they are reached through
 * run_tool and never enter the roster, which is why the library can grow
 * without making everything else worse.
 */
// +5: the Program Foundry verbs (forge_program, run_program, list_programs,
// read_program, delete_program). A program is the VPS-executed sibling of a
// Foundry tool — a categorically new capability, not a sibling of an existing
// verb — so it earns roster slots the same way the Tool Foundry's did, and the
// same deliberate speed bump applies: every other tool got slightly harder to
// select, which the description quality of these five has to earn back.
//
// +2 (Card Catalog Stage 2): search_book_text and read_span — the two reading
// primitives the MEASURED E2 quote gap demands (catalog mode lost exact-quote
// retrieval 6/11 vs 8/11, every loss a deep-sentence seek a 5-round budget
// couldn't make; docs/stage2-card-pointers.md). Neither is a sibling of an
// existing verb: one finds exact wording, one dereferences a memory card's
// verified pointers. The cost is accepted against a hard check: the frozen E2
// set is rerun with these on the roster, and if the quote criteria still
// fail, they haven't earned their slots and the catalog default stays held.
//
// +4 (the library agent, docs/library-agent.md §2): set_loaded_books,
// manage_shelf, save_to_library, delete_book. The user asked for hands-free
// control of the library — loading shelves into the chat, making and filling
// shelves, saving what the assistant wrote as a book, deleting books — and
// none of it existed as a verb. Consolidation was applied first: no
// list_shelves (list_books grew a shelves array), one action-enum shelf verb
// instead of five siblings (sibling expansion is measured at −8 to −19 points
// of call accuracy; merging semantically overlapping tools at +5 to +22 —
// the research digest in docs/library-agent-research.md), and set_active_book
// kept as a READER verb rather than a second load verb. Four slots is the
// floor for four distinct objects (conversation focus · shelf · document ·
// book), each with a description written as documentation.
//
// +1 (the book Trash): restore_book. delete_book became a MOVE to the Trash
// rather than a permanent delete, which is only half a feature — an action
// the user can undo in the Vault but not by voice is not undoable in the
// conversation where they regretted it. It could not fold into delete_book
// as an action enum without the verb's own name lying about half its
// behaviour, and it is the cheapest kind of slot to add: one object, one
// intent, a description that names no sibling.
//
// +5 (the Notebooks tab, hands-free): update_wiki, manage_chain, review_notes,
// move_workspace_item, open_view. The user asked that Chat be able to work
// every notebook feature, and five of them had no verb at all: renaming,
// recolouring and moving a notebook; making and changing saved sets; Daily
// recall; refiling a Workspace file; and simply SHOWING a notebook, note or
// file. Consolidation came first, as above: nesting and colour went onto
// create_wiki and list_wikis rather than new verbs, files-in-a-notebook onto
// list_workspace_items, "Just chat" onto set_active_neurons, saved sets got
// ONE action-enum verb instead of three, recall ONE instead of two, and
// open_view is a single navigation verb for every screen rather than one per
// tab. Five slots for five distinct objects (notebook · saved set · review ·
// file filing · the screen).
//
// +1 (ending hands-free by voice): end_hands_free. The user asked to be able
// to tell the AI to stop hands-free when something interrupts them on the go.
// Plain commands ("stop hands-free", "stop listening") never reach a model at
// all — lib/handsFreeStop.ts matches them on the device — so this slot is the
// fallback for everything said less plainly, and it folds into no existing
// verb: open_view only LOOKS, and nothing else touches the mic. One object
// (the voice session), one intent, a description that names no sibling.
// Since then (+0): change_modes took its slot. The user asked that Chat turn
// hands-free ON too, and work the other switches of the conversation; one verb
// with a field per switch, not a verb per switch.
//
// +1 (the calendar): calendar. The user asked to manage their calendar from
// the chat. The calendar is Equilibrium, a separate app, and nothing here
// could reach it. It is ONE action-enum verb for fifteen actions over four
// objects (day, task, weekly block, goal), not a verb per action, for the
// sibling-expansion cost measured above. And it is on the roster only while a
// calendar is linked on the device (off_calendar_unlinked in
// toolAvailability.ts), so for everyone else the roster is the size it was.
//
// +1 (chapterizing by voice): detect_chapters. The user asked that Chat be
// able to pick a book from the library and chapterize it. Chapter detection
// existed only as a button on the book's card. It folds into no existing
// verb: isolate_chapter makes ONE chapter from a page range the caller
// already knows, and this reads the whole PDF to find them all (and replaces
// what was there). One object (a book's chapter list), one intent.
//
// +1 (Covered): covered. The user asked to read and change Covered, his
// separate app for needs, subscriptions and spending, from the chat, the way
// `calendar` reaches Equilibrium. Same shape for the same reason: ONE
// action-enum verb for fifteen actions, not a verb per action, and it is on
// the roster only while a Covered wall is linked on the device
// (off_covered_unlinked in toolAvailability.ts), so for everyone else the
// roster is the size it was. It folds into nothing: no other verb leaves the
// app for money records.
//
// +1 (reading activity): library_activity. The user asked Chat which of four
// books they had opened and for how long, and it could not say. It folds into
// no sibling: list_books' definition is pinned by the E2 certification, so it
// could carry the numbers but never say so, and a whole library of them would
// pass the 24,000-character result cap. One object (the reading log), one intent.
//
// +1 (wormholes): search_by_meaning. "Which of my books disagree with this?"
// has no words to search for, so search_book_text (exact words, and the
// loaded books first) can't answer it, and folding it in would give one verb
// two meanings of "match". On the roster only once Bookworm has read the
// library on this device (off_library_unread), so for everyone else the
// roster is the size it was.
//
// +1 (the phone): phone. The user asked that Bookworm control his Android
// phone. ONE action-enum verb for fourteen actions, the calendar's shape for
// the calendar's reason, and on the roster only inside the Android app
// (off_phone_app), so in every browser the roster is the size it was.
//
// +1 (phone programs): phone_program. The user asked to describe a program once
// and run it by name. Its steps are nested data with their own rules (repeat,
// if, wait), which as one more action of `phone` would put fields on that verb
// that mean nothing to the other seventeen. On the roster only inside the
// Android app, 4.4 or newer (off_phone_programs).
//
// +1 (the screen): phone_screen. The user asked for Bookworm to use other apps
// for them, like an agent on a laptop. One verb: a task goes to a loop of its
// own (lib/phone/screenAgent.ts) and its many small actions never reach this
// roster. Withheld outside the Android app, 4.5 or newer (off_phone_screen).
//
// +1 (coverage): book_coverage. The user asked that each book keep track of
// what has been covered. library_activity is a read over the whole library's
// time record; this is one book's pages, and it WRITES ("I already read
// chapter 3"), which a read-class verb that is recovered from prose must not.
const ROSTER_BUDGET = 95;

describe("the tool roster stays within its stated budget", () => {
  it(`ships at most ${ROSTER_BUDGET} tools`, () => {
    expect(CHAT_TOOL_DEFINITIONS.length).toBeLessThanOrEqual(ROSTER_BUDGET);
  });

  it("every tool has a name and a description the model can act on", () => {
    for (const def of CHAT_TOOL_DEFINITIONS as ReadonlyArray<any>) {
      const fn = def?.function;
      expect(fn?.name, JSON.stringify(def).slice(0, 80)).toMatch(/^[a-z][a-z0-9_]*$/);
      // Short blurbs are the measured cheap lever on call rate; a stub is a
      // tool the model will not reach for.
      expect(String(fn?.description || "").length, fn?.name).toBeGreaterThan(40);
    }
  });

  it("no two tools share a name", () => {
    const names = (CHAT_TOOL_DEFINITIONS as ReadonlyArray<any>).map((d) => d.function.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
