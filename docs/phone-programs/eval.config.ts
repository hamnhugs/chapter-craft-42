import base from "../../vitest.config";
const b = base as { test?: object };
export default { ...b, test: { ...b.test, include: ["docs/phone-programs/model-eval.test.ts"] } };
