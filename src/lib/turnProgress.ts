// What the turn being worked on is really doing, for whoever keeps the person
// company meanwhile (lib/companion.ts). Written by ChatContext as it happens,
// so nothing said about progress has to be made up.

export interface Step { doing: string; did?: string; ok?: boolean }
export interface TurnWork { id: string; voice: boolean; steps: Step[]; /** The answer itself is being written. */ writing: boolean; /** Goes up with every change. */ rev: number }

/** What a tool is for, as the end of "I'm …". First match wins. */
const DOING: [RegExp, string][] = [
  [/^(?:get_chapter_text|read_span|get_book|list_books)$/, "reading the book"],
  [/^(?:search_book_text|search_by_meaning)$/, "looking through your books"],
  [/^(?:library_activity|book_coverage)$/, "checking what you've read"],
  [/^web_search/, "searching the web"],
  [/(?:image|picture|photo)/, "working on the picture"],
  [/video/, "working on the video"],
  [/^calendar/, "checking your calendar"],
  [/^covered/, "checking your spending"],
  [/^phone/, "using your phone"],
  [/program|tool/, "running one of your tools"],
  [/shelf|loaded_books/, "sorting your books"],
  [/^(?:search_wiki|list_|read_|get_|review_)/, "looking through your notes"],
  [/^(?:save|create|update|add|capture|remember|write)/, "saving that"],
  [/^(?:delete|remove|forget|move|rename|manage)/, "making that change"],
];
export const doingOf = (tool: string): string => DOING.find(([re]) => re.test(tool))?.[1] ?? "working on it";

let work: TurnWork | null = null;
const edit = (id: string, fn: (w: TurnWork) => Partial<TurnWork>) => { if (work?.id === id) work = { ...work, ...fn(work), rev: work.rev + 1 }; };

export const turnProgress = {
  get: (): TurnWork | null => work,
  begin(id: string, voice: boolean) { work = { id, voice, steps: [], writing: false, rev: 0 }; },
  doing(id: string, tool: string) { edit(id, (w) => ({ steps: [...w.steps, { doing: doingOf(tool) }], writing: false })); },
  did(id: string, summary: string, ok: boolean) {
    edit(id, (w) => ({ steps: w.steps.map((s, i) => (i === w.steps.length - 1 ? { ...s, did: summary.replace(/\s+/g, " ").slice(0, 160), ok } : s)) }));
  },
  writing(id: string) { if (work?.id === id && !work.writing) edit(id, () => ({ writing: true })); },
  end(id: string) { if (work?.id === id) work = null; },
};
