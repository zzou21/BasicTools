const { updateElectronApp } = require('update-electron-app')
updateElectronApp()

const { app, BrowserWindow, ipcMain, shell, dialog} = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
require('./tools/imageConverter')
require('./tools/pdfMerger')
require('./tools/fileFinder')
require('./tools/imageCompressor')


// listener for different tools being called by buttons and provide file paths for destinations
ipcMain.on('open-tool', (event, toolName) => {
  const toolPaths = {
    home: path.join(__dirname, '../renderer/index.html'),
    about: path.join(__dirname, '../renderer/about/about.html'),
    fileFinder: path.join(__dirname, '../renderer/tools/fileFinder/fileFinder.html'),
    imageConverter: path.join(__dirname, '../renderer/tools/imageConverter/imageConverter.html'),
    pdfMerger: path.join(__dirname, '../renderer/tools/pdfMerger/pdfMerger.html'),
    imageCompressor: path.join(__dirname, '../renderer/tools/imageCompressor/imageCompressor.html')
    // add more tool links below
  }

  if (toolPaths[toolName]) {
    BrowserWindow.getFocusedWindow().loadFile(toolPaths[toolName])
  }
})
const createWindow = () => {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
        preload: path.join(__dirname, "../preload/preload.js")
    }
  })

  // autoUpdater.checkForUpdatesAndNotify() //automatically checks for new updates

  win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
    ipcMain.handle("ping", ()=> "pong")
    createWindow()
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// This is to help the app open external links that are not linked to other pages in the app
ipcMain.on('open-external', (event, url) => {
  shell.openExternal(url)
})
