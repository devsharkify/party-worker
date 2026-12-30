// Expo SDK 54 getDefaultConfig auto-detects the pnpm workspace root.
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
// The server address is written into the bundle, so a build for another address must not reuse this cache.
config.cacheVersion = `${config.cacheVersion ?? ""}|${process.env.EXPO_PUBLIC_API_URL ?? ""}`;
module.exports = config;
