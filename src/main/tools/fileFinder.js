const path = require('node:path')
const fsp = require('node:fs/promises')
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron/main')

// Recursively search for files matching a term
ipcMain.handle('search-files', async (event, startPath, searchTerm) => {
  searchTerm = searchTerm.toLowerCase()
  const results = []
  const stack = [path.resolve(startPath)]

  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = await fsp.readdir(current, { withFileTypes: true })
    } catch {
      continue // skip directories we can't read
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue // skip hidden files

      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() && entry.name.toLowerCase().includes(searchTerm)) {
        results.push(fullPath)
      }
    }
  }

  return results
})

// Give the renderer the standard folder locations (works on Mac and Windows)
ipcMain.handle('get-default-dirs', () => ({
  desktop:   app.getPath('desktop'),
  downloads: app.getPath('downloads'),
  documents: app.getPath('documents'),
}))

// Open a directory picker and return the chosen path
ipcMain.handle('select-directory', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
    title: 'Select a directory to search',
    defaultPath: app.getPath('desktop'),
  })
  return result.canceled ? null : result.filePaths[0]
})

// Open a file with the system default app
ipcMain.on('open-file', (event, filePath) => {
  shell.openPath(filePath)
})