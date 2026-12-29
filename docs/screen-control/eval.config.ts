import base from "../../vitest.config";
const b = base as { test?: object };
export default { ...b, test: { ...b.test, include: ["docs/screen-control/model-eval.test.ts"] } };
