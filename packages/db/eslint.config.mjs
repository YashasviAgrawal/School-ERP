import node from "@erp/config/eslint/node.mjs";

export default [...node, { ignores: ["src/generated/**", "dist/**"] }];
