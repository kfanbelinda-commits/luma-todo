'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('luma', {
  projectNoteDocument: (id, action, html) => ipcRenderer.invoke('project-note:document', id, action, html),
  projectNotesPerform: (id, action, noteId) => ipcRenderer.invoke('project-notes:perform', id, action, noteId),
  projectNoteSelection: () => ipcRenderer.invoke('project-note:selection'),
  selectProjectNote: id => ipcRenderer.invoke('project-note:select', id),
  closeProjectNotePanel: () => ipcRenderer.invoke('project-note:close'),
  onProjectNoteSelection: callback => { ipcRenderer.on('project-note:selection', (_event, value) => callback(value)); },
  onProjectNoteClose: callback => { ipcRenderer.on('project-note:request-close', () => callback()); },
});
