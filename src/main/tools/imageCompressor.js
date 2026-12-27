/* for the image compressor & resizer tool
 *
 * This file runs in the main process and stays light: file dialogs, fast
 * thumbnails from the operating system, and sizes read from file headers.
 * Everything slow (decoding, resizing, encoding, saving) is sent to
 * imageCompressorWorker.js, which runs in a separate background process.
 */

const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, utilityProcess } = require('electron/main')
const path = require('node:path')
const fs = require('node:fs')
const { imageSize } = require('image-size')

const HEIC_EXTENSIONS = new Set(['.heic', '.heif'])
const THUMB_SIDE = 320      // longest side of the card thumbnails

// macOS (Quick Look) and Windows (Explorer) can make thumbnails much faster
// than decoding the whole photo in JavaScript. Linux can't, so it uses Jimp.
const OS_THUMBNAILS = process.platform === 'darwin' || process.platform === 'win32'
const OS_THUMBNAIL_TIMEOUT = 3000   // ms; fall back to Jimp if the OS takes longer

// background worker
// Started the first time it's needed. If it crashes (for example, out of
// memory on a huge photo), the waiting jobs fail with a message and the next
// job starts a fresh worker.
let worker = null
let workerReady = null      // promise that resolves once the worker process has started
let nextJobId = 1
const waitingJobs = new Map()   // job id -> { resolve, reject, onProgress }

function startWorker() {
  if (workerReady) return workerReady

  worker = utilityProcess.fork(path.join(__dirname, 'imageCompressorWorker.js'), [], {
    serviceName: 'Basic Tools Image Worker',
  })

  worker.on('message', (message) => {
    const job = waitingJobs.get(message.id)
    if (!job) return
    if (message.progress) {
      if (job.onProgress) job.onProgress(message.progress)
      return
    }
    waitingJobs.delete(message.id)
    if (message.error) job.reject(new Error(message.error))
    else job.resolve(message.result)
  })

  workerReady = new Promise((resolve, reject) => {
    worker.once('spawn', resolve)
    worker.once('exit', () => reject(new Error('The image worker could not start.')))
  })

  worker.once('exit', () => {
    worker = null
    workerReady = null
    for (const job of waitingJobs.values()) {
      job.reject(new Error('The image worker stopped unexpectedly (the photo may be too large). Please try again.'))
    }
    waitingJobs.clear()
  })

  return workerReady
}

async function runInWorker(type, payload, onProgress) {
  await startWorker()
  if (!worker) throw new Error('The image worker stopped unexpectedly. Please try again.')
  return new Promise((resolve, reject) => {
    const id = nextJobId++
    waitingJobs.set(id, { resolve, reject, onProgress })
    worker.postMessage({ id, type, payload })
  })
}

// fast thumbnail from the operating system, or null if it can't make one
async function osThumbnail(filePath) {
  if (!OS_THUMBNAILS) return null
  let timer
  try {
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), OS_THUMBNAIL_TIMEOUT)
    })
    const thumb = await Promise.race([
      nativeImage.createThumbnailFromPath(filePath, { width: THUMB_SIDE, height: THUMB_SIDE }),
      timeout,
    ])
    return thumb.isEmpty() ? null : thumb.toDataURL()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// width/height read from the file header, without decoding the photo
// Returns null for HEIC: image-size reports the size of one 512-pixel tile of
// an iPhone photo, not the whole photo. Those sizes come from the first decode.
function headerSize(filePath) {
  if (HEIC_EXTENSIONS.has(path.extname(filePath).toLowerCase())) return null
  // the header is near the start, so read only the first 256 KB
  // (helps with photos on slow or cloud-synced drives); read the whole file if that's not enough
  for (const buffer of [readStart(filePath, 256 * 1024), null]) {
    try {
      const { width, height, orientation } = imageSize(buffer || fs.readFileSync(filePath))
      if (!width || !height) continue
      // EXIF orientation 5-8 means the photo is turned 90°, so width and height swap
      return orientation >= 5 ? { width: height, height: width } : { width, height }
    } catch {
      // try again with the whole file
    }
  }
  return null
}

function readStart(filePath, bytes) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const read = fs.readSync(fd, buffer, 0, bytes, 0)
    return buffer.subarray(0, read)
  } finally {
    fs.closeSync(fd)
  }
}

// select images
ipcMain.handle('compressor-select-files', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win, {
    title: 'Select Images to Compress or Resize',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'heic', 'heif'] }]
  })
  return result.canceled ? [] : result.filePaths
})

// select output folder
ipcMain.handle('compressor-select-output-dir', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win, {
    title: 'Select Output Directory',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: app.getPath('desktop'),
  })
  return result.canceled ? null : result.filePaths[0]
})

// size, dimensions and a small thumbnail for one image
// width/height can be null (HEIC): the page then waits for the first estimate.
ipcMain.handle('compressor-load-info', async (event, filePath) => {
  try {
    const size = fs.statSync(filePath).size
    const isHeic = HEIC_EXTENSIONS.has(path.extname(filePath).toLowerCase())

    // fast path: OS thumbnail + size from the file header
    const thumb = await osThumbnail(filePath)
    const dims = thumb ? headerSize(filePath) : null
    if (thumb && (dims || isHeic)) {
      return {
        success: true,
        size,
        width: dims ? dims.width : null,
        height: dims ? dims.height : null,
        thumb,
      }
    }

    // slow path in the worker; also reports a proper error for files that can't be opened
    const info = await runInWorker('thumbnail', { filePath })
    return { success: true, size, ...info }
  } catch (err) {
    return { success: false, error: err.message }
  }
})

// decode a photo only to learn its real pixel size (used for HEIC when no
// estimate can run yet, e.g. the user picked a custom size before it was measured)
ipcMain.handle('compressor-measure', async (event, filePath) => {
  try {
    return { success: true, ...(await runInWorker('measure', { filePath })) }
  } catch (err) {
    return { success: false, error: err.message }
  }
})

// estimate the final file size by actually encoding the image (nothing is saved)
ipcMain.handle('compressor-estimate', async (event, filePath, settings) => {
  try {
    return { success: true, ...(await runInWorker('estimate', { filePath, settings })) }
  } catch (err) {
    return { success: false, error: err.message }
  }
})

// full-size image for the enlarged view
// settings = null -> the original image; otherwise the result with those settings
ipcMain.handle('compressor-preview', async (event, filePath, settings) => {
  try {
    return { success: true, ...(await runInWorker('preview', { filePath, settings })) }
  } catch (err) {
    return { success: false, error: err.message }
  }
})

// compress/resize and save every image
ipcMain.handle('compressor-save', async (event, { items, outputDir }) => {
  const sendProgress = (progress) => {
    if (!event.sender.isDestroyed()) event.sender.send('compressor-progress', progress)
  }
  try {
    return await runInWorker('save', { items, outputDir }, sendProgress)
  } catch (err) {
    // the worker crashed part-way: report every image as failed
    return {
      successful: [],
      failed: items.map(item => ({ file: path.basename(item.filePath), error: err.message })),
      originalBytes: 0,
      savedBytes: 0,
    }
  }
})

ipcMain.on('compressor-open-output-dir', (event, dirPath) => {
  shell.openPath(dirPath)
})