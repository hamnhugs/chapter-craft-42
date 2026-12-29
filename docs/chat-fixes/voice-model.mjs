/** A stand-in model: calls change_modes once, then says `text`. */
export const launchModel = (args, text) => {
  let called = false;
  return (body) => {
    if (called || !body.tools?.some((t) => t.function.name === "change_modes")) return { text };
    called = true;
    return { tool: "change_modes", args };
  };
};
