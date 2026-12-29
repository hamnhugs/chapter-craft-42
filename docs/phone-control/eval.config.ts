import { mergeConfig, defineConfig } from "vitest/config";
import base from "../../vitest.config";
export default mergeConfig(base, defineConfig({ test: { include: ["docs/phone-control/model-eval.test.ts"] } }));
