import eslint from "@eslint/js";
import preferArrowFunctions from "eslint-plugin-prefer-arrow-functions";
import globals from "globals";
import noCoreStorageImport from "./scripts/quality/rules/no-core-storage-import.mjs";
import staticArchitectureImports from "./scripts/quality/rules/static-architecture-imports.mjs";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      ".test-build/**",
      ".test-artifacts/**",
      "scripts/quality/fixtures/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,cjs,mjs}"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ["**/*.{js,cjs,mjs,ts,tsx}"],
    plugins: {
      "prefer-arrow-functions": preferArrowFunctions,
      quality: {
        rules: {
          "no-core-storage-import": noCoreStorageImport,
          "static-architecture-imports": staticArchitectureImports,
        },
      },
    },
    rules: {
      "prefer-arrow-functions/prefer-arrow-functions": [
        "error",
        {
          allowNamedFunctions: false,
          allowObjectProperties: false,
          classPropertiesAllowed: false,
          disallowPrototype: false,
          returnStyle: "unchanged",
          singleReturnOnly: false,
        },
      ],
      "quality/no-core-storage-import": "error",
      "quality/static-architecture-imports": "error",
    },
  },
  {
    // CommonJS child-process fixtures intentionally exercise `require()`.
    files: ["tests/**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  }
);
