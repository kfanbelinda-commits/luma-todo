'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('luma', {
  projectNoteDocument: (id, action, html) => ipcRenderer.invoke('project-note:document', id, action, html),
  projectNotesPerform: (id, action, noteId) => ipcRenderer.invoke('project-notes:perform', id, action, noteId),
  projectNoteSelection: () => ipcRenderer.invoke('project-note:selection'),
  selectProjectNote: id => ipcRenderer.invoke('project-note:select', id),
  closeProjectNotePanel: () => ipcRenderer.invoke('project-note:close'),
  resizeProjectNote: (phase, x) => ipcRenderer.invoke('project-note:resize', phase, x),
  nudgeProjectNote: delta => ipcRenderer.invoke('project-note:nudge', delta),
  setProjectNoteFontSize: size => ipcRenderer.invoke('project-note:font-size', size),
  onProjectNoteAppearance: callback => { ipcRenderer.on('project-note:appearance', (_event, value) => callback(value)); },
  onProjectNoteEdge: callback => { ipcRenderer.on('project-note:edge', (_event, side) => callback(side)); },
  onProjectNoteSelection: callback => { ipcRenderer.on('project-note:selection', (_event, value) => callback(value)); },
  onProjectNoteClose: callback => { ipcRenderer.on('project-note:request-close', () => callback()); },
});
