import node from "./node.mjs";

/** NestJS: injected classes must stay value imports, so type-only import rules are relaxed. */
export default [
  ...node,
  {
    rules: {
      "@typescript-eslint/consistent-type-imports": "off",
      "@typescript-eslint/no-extraneous-class": "off",
    },
  },
];
