'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('binder', {
  getState: call('state:get'),
  autocomplete: call('cards:autocomplete'),
  named: call('cards:named'),
  printings: call('cards:printings'),
  details: call('cards:details'),
  identify: call('cards:identify'),
  savePhoto: call('photos:save'),
  findDuplicate: call('collection:findDuplicate'),
  add: call('collection:add'),
  update: call('collection:update'),
  remove: call('collection:remove'),
  addLocation: call('locations:add'),
  removeLocation: call('locations:remove'),
  refreshPrices: call('prices:refresh'),
  exportCsv: call('export:csv'),
  openScryfall: call('open:scryfall'),
  onStateChanged: (fn) => ipcRenderer.on('state-changed', () => fn()),
});
