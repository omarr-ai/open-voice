import globals from "globals";

export default [
  { ignores: ["node_modules/**", "src-tauri/**"] },
  {
    files: ["frontend/scripts/**/*.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "script", globals: globals.browser },
    rules: { "no-undef": "error", "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }], "no-unreachable": "error", "no-constant-condition": "error" },
  },
];
