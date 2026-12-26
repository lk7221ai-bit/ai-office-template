import { readLocalJson } from './read-json.mjs';

const noAdapter = {
  async readObservations() {
    return { schemaVersion: 1, devices: [] };
  }
};

const fileAdapter = {
  async readObservations({ root }) {
    return readLocalJson(new URL('observations.local.json', root));
  }
};

export const adapters = new Map([
  ['none', noAdapter],
  ['local-file', fileAdapter]
]);
