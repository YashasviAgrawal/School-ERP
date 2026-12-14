// Expo works out the monorepo (workspace root, shared node_modules) by itself.
const { getDefaultConfig } = require("expo/metro-config");

module.exports = getDefaultConfig(__dirname);
