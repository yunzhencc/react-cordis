const { removeEagerLoaderEvaluator } = require('@react-cordis/vite/loader-browser-source');

module.exports = source => removeEagerLoaderEvaluator(source)
  .replace(/^import (\w+) from "node:(?:url|fs|fs\/promises|path|timers\/promises)";$/gm, 'const $1 = new Proxy({}, { get() { throw new Error("Cordis browser requires a static loader registry"); } });')
  .replaceAll('process.platform', '"browser"')
  .replaceAll('process.versions.node', '"0.0.0"')
  .replaceAll('process.execArgv', '[]')
  .replaceAll('process.env.CORDIS_SHARED', 'undefined');
