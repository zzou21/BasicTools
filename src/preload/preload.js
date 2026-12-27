const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('versions', {
  node: () => process.versions.node,
  chrome: () => process.versions.chrome,
  electron: () => process.versions.electron,
  ping: () => ipcRenderer.invoke("ping")
  // we can also expose variables, not just functions
})

contextBridge.exposeInMainWorld('api', {
  openTool: (toolName) => ipcRenderer.send('open-tool', toolName),
  openExternal:  (url)      => ipcRenderer.send('open-external', url),
  
  // These are for the file finder tool:
  selectDirectory: ()         => ipcRenderer.invoke('select-directory'),
  searchFiles:     (dir, term)=> ipcRenderer.invoke('search-files', dir, term),
  openFile:        (filePath) => ipcRenderer.send('open-file', filePath),
  getDefaultDirs:  ()         => ipcRenderer.invoke('get-default-dirs'),


  // Will add more tool functions below this.
})

// This is for image converter tool:
contextBridge.exposeInMainWorld('converterApi', {
  selectFiles:    ()           => ipcRenderer.invoke('converter-select-files'),
  selectOutputDir:()           => ipcRenderer.invoke('converter-select-output-dir'),
  convert:        (options)    => ipcRenderer.invoke('converter-convert', options),
  openOutputDir:  (dirPath)    => ipcRenderer.send('converter-open-output-dir', dirPath),
  onProgress:     (callback)   => ipcRenderer.on('converter-progress', (event, data) => callback(data)),
  getPreview: (filePath) => ipcRenderer.invoke('converter-get-preview', filePath),
})

// This is for the PDF merger tool:
contextBridge.exposeInMainWorld('pdfMergerApi', {
  selectFiles:    ()        => ipcRenderer.invoke('merger-select-files'),
  selectOutputDir:()        => ipcRenderer.invoke('merger-select-output-dir'),
  merge:          (options) => ipcRenderer.invoke('merger-merge', options),
  openOutputDir:  (dirPath) => ipcRenderer.send('converter-open-output-dir', dirPath),
})

// This is for the image compressor & resizer tool:
contextBridge.exposeInMainWorld('compressorApi', {
  selectFiles:    ()                   => ipcRenderer.invoke('compressor-select-files'),
  selectOutputDir:()                   => ipcRenderer.invoke('compressor-select-output-dir'),
  loadInfo:       (filePath)           => ipcRenderer.invoke('compressor-load-info', filePath),
  measure:        (filePath)           => ipcRenderer.invoke('compressor-measure', filePath),
  estimate:       (filePath, settings) => ipcRenderer.invoke('compressor-estimate', filePath, settings),
  preview:        (filePath, settings) => ipcRenderer.invoke('compressor-preview', filePath, settings),
  save:           (options)            => ipcRenderer.invoke('compressor-save', options),
  openOutputDir:  (dirPath)            => ipcRenderer.send('compressor-open-output-dir', dirPath),
  onProgress:     (callback)           => ipcRenderer.on('compressor-progress', (event, data) => callback(data)),
})