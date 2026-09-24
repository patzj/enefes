import js from "@eslint/js";
import babelParser from "@babel/eslint-parser";

export default [
  {
    ignores: ["dist/**", "coverage/**"],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,ts}"],
    rules: {
      semi: ["error", "always"],
    },
  },
  {
    files: ["**/*.ts"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          plugins: ["@babel/plugin-syntax-typescript"],
        },
      },
      globals: {
        TextDecoder: "readonly",
        TextEncoder: "readonly",
      },
    },
  },
];
