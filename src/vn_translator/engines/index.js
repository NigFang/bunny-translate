const { renpyAdapter } = require('./renpy');
const { rpgmakerAdapter } = require('./rpgmaker');
const { kirikiriAdapter } = require('./kirikiri');
const { catalogsAdapter } = require('./catalogs');

const ADAPTERS = {
  renpy: renpyAdapter,
  rpgmaker_mv: rpgmakerAdapter,
  rpgmaker_mz: rpgmakerAdapter,
  kirikiri: kirikiriAdapter,
  catalogs: catalogsAdapter
};

function getAdapter(engineId) {
  const adapter = ADAPTERS[engineId];
  if (!adapter) {
    throw new Error(`Engine "${engineId}" requires an external sidecar or live dialogue hook (not yet unpacked into loose scripts).`);
  }
  return adapter;
}

module.exports = { ADAPTERS, getAdapter };
