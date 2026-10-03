import js from "@eslint/js";
import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";

export default [
  {
    ignores: ["dist/**", "coverage/**"],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,ts}"],
    rules: {
      "eol-last": ["error", "always"],
      semi: ["error", "always"],
    },
  },
  {
    files: ["**/*.ts"],
    plugins: {
      "@typescript-eslint": tsPlugin,
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": "error",
    },
    languageOptions: {
      parser: tsParser,
      globals: {
        TextDecoder: "readonly",
        TextEncoder: "readonly",
      },
    },
  },
];
