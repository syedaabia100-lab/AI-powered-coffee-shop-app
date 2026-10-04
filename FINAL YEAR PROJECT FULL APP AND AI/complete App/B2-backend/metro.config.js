// Metro configuration to exclude backup/old files from bundling
// This prevents Metro from attempting to parse files like *.backup.tsx or *.old.tsx

const { getDefaultConfig } = require('@expo/metro-config');
const exclusionList = require('metro-config/src/defaults/exclusionList');

/** @type {import('metro-config').MetroConfig} */
module.exports = (async () => {
  const config = await getDefaultConfig(__dirname);

  // Exclude any files ending with .backup.tsx or .old.tsx anywhere in the project
  config.resolver.blockList = exclusionList([
    /.*\.backup\.tsx$/,
    /.*\.old\.tsx$/,
  ]);

  return config;
})();
