// The single source of truth for per-tool AI permissions.
//
// History, and why this file exists: the settings screen shipped 19 toggles
// and claimed the executor enforced all of them, but each executor case
// carried its own hand-written gate — 9 had one, 10 did not, and 3 more
// permissions were enforced in code with no toggle to reach them. This file
// makes the claim structural: the UI renders PERMISSION_GROUPS, the executor
// enforces TOOL_PERMISSION at ONE choke point, and a coverage test fails the
// build when the two drift apart.
//
// Semantics: every permission defaults to ALLOWED; only an explicit `false`
// in user_settings.chat_tool_permissions blocks. Free/read-only tools
// (list_*, get_*, show_*, search) deliberately have no entry — a permission
// nobody would ever turn off is noise, not control.

export interface PermItem {
  id: string;
  label: string;
  description: string;
  danger?: boolean;
}

export interface PermGroup {
  group: string;
  items: PermItem[];
}

/** Tool name → permission id. Most are 1:1; grouped permissions (one toggle
 *  covering sibling tools) are deliberate and the label says so. */
export const TOOL_PERMISSION: Record<string, string> = {
  // Memory (neurons)
  create_memory_entry: "create_memory_entry",
  update_memory_entry: "update_memory_entry",
  supersede_memory_entry: "supersede_memory_entry",
  delete_memory_entry: "delete_memory_entry",
  link_memory_entries: "link_memory_entries",
  // Wikis (neurons)
  switch_wiki: "switch_wiki",
  create_wiki: "create_wiki",
  update_wiki: "update_wiki",
  delete_wiki: "delete_wiki",
  manage_chain: "manage_chains",
  // Library
  set_active_book: "set_active_book",
  detect_chapters: "detect_chapters",
  isolate_chapter: "isolate_chapter",
  rename_chapter: "rename_chapter",
  delete_chapter: "delete_chapter",
  rename_book: "rename_book",
  // Library agent (docs/library-agent.md §2). manage_shelf's delete action
  // is a BRANCH permission on top (delete_shelf); set_loaded_books' neuron
  // branch re-uses switch_wiki's switch.
  manage_shelf: "manage_shelves",
  set_loaded_books: "set_loaded_books",
  save_to_library: "save_to_library",
  delete_book: "delete_book",
  // Images
  generate_image: "generate_image",
  edit_image: "edit_image",
  save_image_to_memory: "save_image_to_memory",
  delete_image: "delete_image",
  delete_image_memory: "delete_image_memory",
  // Video & 3D
  generate_video: "generate_video",
  generate_splat: "generate_splat",
  delete_video: "delete_video",
  delete_splat: "delete_splat",
  // Workspace
  create_artifact: "create_artifact",
  // Research
  web_search: "web_search",
  // Production
  lock_master_asset: "lock_master_asset",
  delete_master_asset: "delete_master_asset",
  lock_scene: "save_scene",
  delete_scene: "delete_scene",
  accept_generation: "production_ledger",
  reject_generation: "production_ledger",
  // Tool Foundry. The Foundry itself is opt-in (forge_tool / run_tool are
  // deliberately absent here), but DELETING a tool destroys the only copy of
  // its source, so it gets its own off switch on top of the opt-in.
  delete_tool: "delete_tool",
  // Program Foundry (VPS). forge_program / run_program are opt-in and absent
  // here for the same reason; delete_program destroys the only copy of a
  // program's source, so it too gets its own off switch on top of the opt-in.
  delete_program: "delete_program",
  phone: "phone",
  phone_program: "phone_program",
  phone_screen: "phone_screen",
};

/** Permissions enforced INSIDE an executor branch rather than at the tool
 *  boundary — drawing a sheet is free and ungated, but the branch of
 *  create_blueprint_sheet that overwrites a master, and the branch of
 *  create_stage_plan that writes a scene row, each check one of these. The
 *  coverage test knows this list so a branch permission still requires a UI
 *  toggle. */
export const BRANCH_PERMISSIONS: Record<string, string> = {
  save_blueprint_to_master: "create_blueprint_sheet (save_to_master branch)",
  save_scene: "create_stage_plan (save branch) and lock_scene",
  delete_shelf: "manage_shelf (delete branch)",
  // switch_wiki is already a tool permission; set_loaded_books' wiki_ids /
  // chain_id branch honours the same switch (an off switch refuses the
  // branch, the load itself still runs).
  switch_wiki: "switch_wiki, and set_loaded_books (notebook branch)",
  // Looking at the calendar is free; this is every action that changes it.
  change_calendar: "calendar (every action that adds, changes or deletes)",
  // The same for Covered: looking is free.
  change_covered: "covered (every action that adds, changes, stops or deletes)",
};

/** What the settings screen renders. Ids here MUST appear in TOOL_PERMISSION
 *  values or BRANCH_PERMISSIONS keys — the coverage test enforces it. */
export const PERMISSION_GROUPS: PermGroup[] = [
  {
    group: "Notes & notebooks",
    items: [
      { id: "create_memory_entry", label: "Create notes", description: "Let the AI add new notes to your active notebook." },
      { id: "update_memory_entry", label: "Edit notes", description: "Let the AI rewrite existing entries (typo/phrasing fixes)." },
      { id: "supersede_memory_entry", label: "Supersede notes", description: "Let the AI retire an outdated entry and write its corrected replacement, keeping the old version in history. Also disabled when editing is off." },
      { id: "delete_memory_entry", label: "Delete notes", description: "Let the AI permanently remove entries.", danger: true },
      { id: "link_memory_entries", label: "Link / unlink entries", description: "Let the AI create or remove relationships between entries." },
    ],
  },
  {
    group: "Notebooks",
    items: [
      { id: "switch_wiki", label: "Switch active notebook", description: "Allow the AI to change which notebook is in focus." },
      { id: "create_wiki", label: "Create new notebooks", description: "Allow the AI to spin up new notes." },
      { id: "update_wiki", label: "Rename, recolor and move notebooks", description: "Allow the AI to rename a notebook, change its description or color, and move it inside another notebook or back out." },
      { id: "delete_wiki", label: "Delete notebooks", description: "Allow the AI to permanently delete a notebook after you confirm. Notebooks inside it are kept and move up a level.", danger: true },
      { id: "manage_chains", label: "Manage saved sets", description: "Allow the AI to create, change and delete saved sets of notebooks. Deleting a set asks you first and never deletes the notebooks in it." },
    ],
  },
  {
    group: "Library",
    items: [
      { id: "set_active_book", label: "Open books in the reader", description: "Allow the AI to open a book in the Read tab. It never changes which shelf or books are loaded in the chat." },
      { id: "set_loaded_books", label: "Load shelves and books into the chat", description: "Allow the AI to load a shelf or a set of books into the conversation, replacing what was loaded — the same as the Vault's “Chat with this shelf”. You can undo from the message that follows." },
      { id: "detect_chapters", label: "Chapterize books", description: "Allow the AI to detect the chapters of a book in your library, like the Detect button on its card. Telling it to chapterize a book that already has chapters replaces them without asking again." },
      { id: "isolate_chapter", label: "Isolate chapter context", description: "Allow narrowing focus to one chapter." },
      { id: "rename_chapter", label: "Rename chapters", description: "Allow the AI to rename chapters." },
      { id: "delete_chapter", label: "Delete chapters", description: "Allow the AI to remove chapters from a book after you confirm.", danger: true },
      { id: "rename_book", label: "Rename books", description: "Allow the AI to retitle books in your library (single or bulk cleanups)." },
      { id: "manage_shelves", label: "Manage shelves", description: "Allow the AI to create and rename shelves and to put books on them or take them off." },
      { id: "delete_shelf", label: "Delete shelves", description: "Allow the AI to delete a shelf after you say its name. The books on it stay in your library.", danger: true },
      { id: "save_to_library", label: "Save documents to the library", description: "Allow the AI to save something it wrote as a PDF book in your library, labelled as written by the assistant." },
      { id: "delete_book", label: "Delete books", description: "Allow the AI to permanently delete a book — its PDF and chapters — after you say its title. There is no trash.", danger: true },
    ],
  },
  {
    group: "Images",
    items: [
      { id: "generate_image", label: "Generate images", description: "Allow the AI to create new images. Uses your API key." },
      { id: "edit_image", label: "Edit images", description: "Allow the AI to modify existing images. Uses your API key." },
      { id: "save_image_to_memory", label: "Save images to memory", description: "Let the AI file an uploaded or generated image into your notebooks as a note." },
      { id: "delete_image", label: "Delete images", description: "Allow the AI to permanently delete generated or uploaded images after you confirm.", danger: true },
      { id: "delete_image_memory", label: "Delete uploaded image memories", description: "Allow the AI to delete the memory record (caption/search data) of an uploaded picture after you confirm. Removing the picture itself is covered by Delete images.", danger: true },
    ],
  },
  {
    group: "Video & 3D",
    items: [
      { id: "generate_video", label: "Generate video", description: "Allow the AI to create video clips. The most expensive tool in the app — uses your API key." },
      { id: "generate_splat", label: "Generate 3D models", description: "Allow the AI to create 3D splats. Uses your fal.ai key." },
      { id: "delete_video", label: "Delete videos", description: "Allow the AI to permanently delete generated videos after you confirm.", danger: true },
      { id: "delete_splat", label: "Delete 3D models", description: "Allow the AI to permanently delete generated splats after you confirm.", danger: true },
    ],
  },
  {
    group: "Production",
    items: [
      { id: "lock_master_asset", label: "Create master assets", description: "Allow the AI to lock a character/prop bundle as a master asset." },
      { id: "save_blueprint_to_master", label: "Save blueprints to masters", description: "Allow the AI to attach or replace a master's structured blueprint. Replacing an existing blueprint always asks you first." },
      { id: "save_scene", label: "Save production scenes", description: "Allow the AI to save stage plans and lock/unlock shot lists." },
      { id: "production_ledger", label: "Accept / reject takes", description: "Allow the AI to record verdicts on generations in the production ledger." },
      { id: "delete_scene", label: "Delete scenes", description: "Allow the AI to permanently delete a saved scene after you confirm.", danger: true },
      { id: "delete_master_asset", label: "Delete master assets", description: "Allow the AI to permanently delete a master asset after you confirm.", danger: true },
    ],
  },
  {
    group: "Tool Foundry",
    items: [
      { id: "delete_tool", label: "Delete Foundry tools", description: "Let the AI permanently delete a tool it built for you, including its earlier versions. It must ask you first.", danger: true },
    ],
  },
  {
    group: "Program Foundry",
    items: [
      { id: "delete_program", label: "Delete Foundry programs", description: "Let the AI permanently delete a VPS program it built for you, including its earlier versions. It must ask you first.", danger: true },
    ],
  },
  {
    group: "Calendar",
    items: [
      { id: "change_calendar", label: "Change your calendar", description: "Allow the AI to add, change, move and delete tasks, time blocks and goals in your linked Equilibrium calendar, and to mark tasks started, done or missed. With this off it can still look. Deleting asks you first." },
    ],
  },
  {
    group: "Your phone",
    items: [
      { id: "phone", label: "Act on your phone", description: "In the Android app, let the AI open apps, set timers and alarms, show directions, control sound and the flashlight, and walk you through steps. It acts when you ask. Anything that came from a book or a page shows a card first. It never calls or texts by itself: you press the button." },
      { id: "phone_program", label: "Write programs for your phone", description: "Let the AI write programs that run on your phone, made of the same actions. You see every step and save it yourself. Turning this off stops new ones; the ones you saved still run." },
      { id: "phone_screen", label: "Use your phone's screen", description: "Let the AI tap, type and read inside your other apps, once you have turned on screen control in Android. It starts when you say so, and asks before it posts, sends or deletes anything, unless you turn on auto mode. It always asks before spending money, and never touches banks or passwords." },
    ],
  },
  {
    group: "Covered",
    items: [
      { id: "change_covered", label: "Change your Covered wall", description: "Allow the AI to add, change, stop and delete needs, subscriptions and spending in your linked Covered app, add people, and set payday. With this off it can still look. It does what you ask straight away, deleting included, and tells you after." },
    ],
  },
  {
    group: "Workspace",
    items: [
      { id: "create_artifact", label: "Create artifacts", description: "Allow the AI to publish code/markdown artifacts to the workspace." },
    ],
  },
  {
    group: "Research",
    items: [
      { id: "web_search", label: "Web search", description: "Allow the AI to perform web searches." },
    ],
  },
];

/** The standard refusal for a permission the user has switched off. Terminal
 *  (retriable: false) — retrying a permission refusal only burns tokens. */
export function permissionRefusal(toolName: string, permissionId: string) {
  return {
    error: `Tool '${toolName}' is disabled in the user's AI permissions ('${permissionId}' is off). Do not retry — ask the user to enable it in Settings → AI permissions.`,
    retriable: false,
  };
}
