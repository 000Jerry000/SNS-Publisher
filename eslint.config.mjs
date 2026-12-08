import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The web server must not be able to reach a browser or a profile. It talks to the
    // worker through the database only.
    files: ["src/app/**", "src/components/**", "src/server/**", "src/shared/**", "src/platforms/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "playwright",
                "playwright/*",
                "playwright-core",
                "@/modules/browser-manager",
                "@/modules/session-manager",
                "@/modules/*-publisher",
                "@/worker/*",
              ],
              message: "Only the worker process may use browsers. Queue a command instead.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "browser-profiles/**", "data/**"]),
]);

export default eslintConfig;
