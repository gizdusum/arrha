// ESLint flat config for the whole workspace. See docs/ENGINEERING.md ("TypeScript").
// Run from the repo root: `pnpm lint`. Zero warnings allowed (`--max-warnings 0`).
import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

const WEB = "apps/web/**";

// Zero warnings is the bar, so every rule a preset sets to "warn" becomes an error. This also
// lets the baseline in eslint-suppressions.json (which only records errors) cover them.
const warnToError = (config) =>
  config.rules
    ? {
        ...config,
        rules: Object.fromEntries(
          Object.entries(config.rules).map(([name, entry]) => {
            if (entry === "warn" || entry === 1) return [name, "error"];
            if (Array.isArray(entry) && (entry[0] === "warn" || entry[0] === 1)) {
              return [name, ["error", ...entry.slice(1)]];
            }
            return [name, entry];
          }),
        ),
      }
    : config;

export default tseslint
  .config(
    {
      ignores: [
        "**/node_modules/**",
        "**/dist/**",
        "**/.next/**",
        "**/.next-testnet/**",
        "**/.next-mock/**",
        "**/.next-fystack/**",
        "**/.next-beta/**",
        "**/next-env.d.ts",
        "**/playwright-report/**",
        "**/test-results/**",
        "contracts/target/**",
        // Local tool folders (dot folders); .github holds no linted code.
        ".*/**",
      ],
    },
    { linterOptions: { reportUnusedDisableDirectives: "error" } },

    // Plain JS (config files only).
    { files: ["**/*.{js,mjs,cjs}"], extends: [js.configs.recommended] },

    // TypeScript: strict + type-checked + stylistic, typed through each package's tsconfig.
    {
      files: ["**/*.{ts,tsx,mts,cts}"],
      extends: [
        js.configs.recommended,
        tseslint.configs.strictTypeChecked,
        tseslint.configs.stylisticTypeChecked,
      ],
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      },
      rules: {
        // Numbers and bigints (amounts, ledgers) are routinely interpolated into messages.
        "@typescript-eslint/restrict-template-expressions": [
          "error",
          { allowNumber: true, allowBoolean: true },
        ],
        // Errors must be typed: throw Error subclasses only.
        "@typescript-eslint/only-throw-error": "error",
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/no-unused-vars": [
          "error",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
        ],
        "@typescript-eslint/switch-exhaustiveness-check": "error",
        // Tuned: `onClick={() => setOpen(false)}` is idiomatic React; the default flags every
        // such handler (13 of 13 hits on main were this shape). Statement bodies are still checked.
        "@typescript-eslint/no-confusing-void-expression": [
          "error",
          { ignoreArrowShorthand: true },
        ],
        // node:test's `test`/`describe`/`it` return promises the runner awaits itself.
        "@typescript-eslint/no-floating-promises": [
          "error",
          {
            allowForKnownSafeCalls: [
              { from: "package", package: "node:test", name: ["test", "describe", "it", "suite"] },
            ],
          },
        ],
        eqeqeq: ["error", "always"],
        "no-console": "off",
      },
    },

    // Next.js (core web vitals, React, hooks, a11y) for the web app only.
    ...nextVitals.map((c) => ({
      ...c,
      files: c.files ? c.files.map((f) => `apps/web/${f}`) : [WEB],
    })),
    {
      files: [WEB],
      settings: { next: { rootDir: "apps/web" } },
    },

    // Node-side code: tests, scripts, configs.
    {
      files: [
        "scripts/**",
        "deploy/**",
        "packages/relay/**",
        "**/test/**",
        "**/*.test.ts",
        "**/*.config.{ts,mjs}",
        "apps/web/e2e/**",
      ],
      languageOptions: { globals: globals.node },
    },

    // The holding page's one browser script (served as /river.js).
    {
      files: ["apps/holding/src/**/*.js"],
      languageOptions: { globals: globals.browser, sourceType: "script" },
      rules: { strict: ["error", "function"], eqeqeq: ["error", "always"] },
    },

    // Formatting belongs to Prettier; this turns off every rule that fights it. Keep last.
    prettier,
  )
  .map(warnToError);
