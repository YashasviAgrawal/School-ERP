import next from "@erp/config/eslint/next.mjs";

// a component library has no pages directory
export default [...next, { rules: { "@next/next/no-html-link-for-pages": "off" } }];
