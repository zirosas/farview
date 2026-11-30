const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The Cloudflare Worker lives in `server/` and has its own node_modules.
// Keep Metro from crawling it (duplicate React copies, test files, etc.).
const serverDir = path.resolve(__dirname, 'server');
config.resolver.blockList = [
  new RegExp(`^${serverDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/.*$`),
];

module.exports = config;
