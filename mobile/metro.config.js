// The phone app shares its transcript parser with the desktop app and the
// web dashboard: ../shared is plain JS that Metro has to watch and bundle.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, "../shared")];

module.exports = config;
