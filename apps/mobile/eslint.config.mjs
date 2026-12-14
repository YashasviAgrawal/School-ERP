import node from "@erp/config/eslint/node.mjs";

export default [...node, { ignores: ["dist/**", ".expo/**", "metro.config.js", "babel.config.js"] }];
