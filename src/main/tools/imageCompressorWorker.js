/* background worker for the image compressor & resizer tool
 *
 * Runs in its own process (Electron utilityProcess), started by imageCompressor.js.
 * All the slow Jimp work happens here, so the main process stays free and the
 * window keeps responding to clicks, sliders and scrolling while photos are processed.
 *
 * Messages in:  { id, type, payload }      type = measure | thumbnail | estimate | preview | save
 * Messages out: { id, result } or { id, error }, plus { id, progress } while saving
 */

const path = require('node:path')
const fs = require('node:fs')
const heicConvert = require('heic-convert')
const { Jimp } = require('jimp')

const HEIC_EXTENSIONS = new Set(['.heic', '.heif'])
const MAX_SIDE = 20000      // refuse absurd resize targets
const THUMB_SIDE = 320      // longest side of the card thumbnails
const CACHE_SIZE = 2        // decoded images kept in memory (each is width*height*4 bytes)

// small cache of decoded images
// Decoding (especially HEIC) is the slow part, so when the user moves a slider
// we only want to re-encode, not decode the file again.
const decodedCache = new Map()

async function decodeImage(filePath) {
  if (decodedCache.has(filePath)) {
    const cached = decodedCache.get(filePath)
    decodedCache.delete(filePath)          // move to the end = most recently used
    decodedCache.set(filePath, cached)
    return cached
  }

  const ext = path.extname(filePath).toLowerCase()
  let buffer = fs.readFileSync(filePath)

  if (HEIC_EXTENSIONS.has(ext)) {
    const pngBuffer = await heicConvert({ buffer, format: 'PNG' })
    buffer = Buffer.from(pngBuffer)
  }

  const image = await Jimp.read(buffer)

  decodedCache.set(filePath, image)
  while (decodedCache.size > CACHE_SIZE) {
    decodedCache.delete(decodedCache.keys().next().value)  // drop the oldest
  }
  return image
}

// helper functions
function hasTransparency(image) {
  const data = image.bitmap.data
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true
  }
  return false
}

// JPEG has no transparency, so put transparent PNGs on a white background
// (otherwise the transparent parts turn black)
function flattenOnWhite(image) {
  const { width, height } = image.bitmap
  const background = new Jimp({ width, height, color: 0xffffffff })
  background.composite(image, 0, 0)
  return background
}

function toInt(value, min, max) {
  if (value == null || value === '') return null
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, n))
}

// check the settings coming from the page
// resize is one of:
//   { mode: 'none' }                          keep the original size
//   { mode: 'percent', percent: 50 }          scale both sides
//   { mode: 'custom', width: 800, height: 600 }
function cleanSettings(settings = {}) {
  const resize = settings.resize || {}
  let cleanResize = { mode: 'none' }

  if (resize.mode === 'percent') {
    const percent = toInt(resize.percent, 1, 400)
    if (percent) cleanResize = { mode: 'percent', percent }
  } else if (resize.mode === 'custom') {
    const width  = toInt(resize.width, 1, MAX_SIDE)
    const height = toInt(resize.height, 1, MAX_SIDE)
    if (width && height) cleanResize = { mode: 'custom', width, height }
  }

  return {
    format:  settings.format === 'png' ? 'png' : 'jpeg',
    quality: toInt(settings.quality, 1, 100) ?? 80,
    resize:  cleanResize,
  }
}

// the final width/height, worked out from the decoded photo
// (same rounding as the page uses for its "New size" note)
function targetSize(width, height, resize) {
  if (resize.mode === 'percent') {
    return {
      width:  Math.max(1, Math.round(width  * resize.percent / 100)),
      height: Math.max(1, Math.round(height * resize.percent / 100)),
    }
  }
  if (resize.mode === 'custom') {
    return { width: resize.width, height: resize.height }
  }
  return { width, height }
}

// produce the final image bytes for one file with its settings
async function renderImage(filePath, rawSettings) {
  const settings = cleanSettings(rawSettings)
  const source = await decodeImage(filePath)
  let image = source.clone()   // never change the cached original

  const { width: sourceWidth, height: sourceHeight } = source.bitmap
  const target = targetSize(sourceWidth, sourceHeight, settings.resize)
  if (target.width !== sourceWidth || target.height !== sourceHeight) {
    image.resize({ w: target.width, h: target.height })
  }

  let buffer
  let mime
  if (settings.format === 'jpeg') {
    if (hasTransparency(image)) image = flattenOnWhite(image)
    mime = 'image/jpeg'
    buffer = await image.getBuffer(mime, { quality: settings.quality })
  } else {
    mime = 'image/png'
    buffer = await image.getBuffer(mime)
  }

  return {
    buffer,
    mime,
    width: image.bitmap.width,
    height: image.bitmap.height,
    sourceWidth,      // the real size of the original, so the page can correct its early guess
    sourceHeight,
  }
}

// remove characters that aren't allowed in file names on Windows/Mac
function cleanFileName(name) {
  return path.basename(String(name || ''))
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\.(jpe?g|png|heic|heif)$/i, '')
    .trim()
}

// never overwrite an existing file: photo.jpg -> photo (1).jpg -> photo (2).jpg
function uniquePath(dir, stem, ext) {
  let candidate = path.join(dir, `${stem}.${ext}`)
  let counter = 1
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${stem} (${counter}).${ext}`)
    counter++
  }
  return candidate
}

// jobs
const jobs = {
  // decode only, to learn the real pixel size
  async measure({ filePath }) {
    const { width, height } = (await decodeImage(filePath)).bitmap
    return { width, height }
  },

  // slow thumbnail (Linux, or when the OS can't make one)
  async thumbnail({ filePath }) {
    const source = await decodeImage(filePath)
    const { width, height } = source.bitmap

    const scale = Math.min(1, THUMB_SIDE / Math.max(width, height))
    let thumb = source.clone()
    if (scale < 1) {
      thumb.resize({ w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) })
    }
    if (hasTransparency(thumb)) thumb = flattenOnWhite(thumb)
    const thumbBuffer = await thumb.getBuffer('image/jpeg', { quality: 80 })

    return { width, height, thumb: `data:image/jpeg;base64,${thumbBuffer.toString('base64')}` }
  },

  // encode with the settings, but only report the size (nothing is saved)
  async estimate({ filePath, settings }) {
    const { buffer, width, height, sourceWidth, sourceHeight } = await renderImage(filePath, settings)
    return { bytes: buffer.length, width, height, sourceWidth, sourceHeight }
  },

  // full-size image for the enlarged view
  // settings = null -> the original image; otherwise the result with those settings
  async preview({ filePath, settings }) {
    const rendered = settings
      ? await renderImage(filePath, settings)
      : await renderImage(filePath, { format: 'jpeg', quality: 92 })
    return {
      dataUrl: `data:${rendered.mime};base64,${rendered.buffer.toString('base64')}`,
      width: rendered.width,
      height: rendered.height,
      sourceWidth: rendered.sourceWidth,
      sourceHeight: rendered.sourceHeight,
      bytes: rendered.buffer.length,
    }
  },

  // compress/resize and save every image
  async save({ items, outputDir }, sendProgress) {
    const results = { successful: [], failed: [], originalBytes: 0, savedBytes: 0 }

    for (let i = 0; i < items.length; i++) {
      const { filePath, settings, outputName } = items[i]

      try {
        const { buffer } = await renderImage(filePath, settings)
        const ext = cleanSettings(settings).format === 'png' ? 'png' : 'jpg'
        const stem = cleanFileName(outputName) ||
          `${path.basename(filePath, path.extname(filePath))}_compressed`
        const outputPath = uniquePath(outputDir, stem, ext)

        fs.writeFileSync(outputPath, buffer)

        results.successful.push({ file: path.basename(outputPath), bytes: buffer.length })
        results.originalBytes += fs.statSync(filePath).size
        results.savedBytes += buffer.length
      } catch (err) {
        results.failed.push({ file: path.basename(filePath), error: err.message })
      }

      sendProgress({
        current: i + 1,
        total: items.length,
        percent: Math.round(((i + 1) / items.length) * 100)
      })
    }

    return results
  },
}

// message handling
// Jobs run one at a time, in the order they arrive, so two big photos are
// never held in memory at once by two different jobs.
let chain = Promise.resolve()

process.parentPort.on('message', (event) => {
  const { id, type, payload } = event.data

  chain = chain.then(async () => {
    try {
      if (!jobs[type]) throw new Error(`Unknown job: ${type}`)
      const sendProgress = (progress) => process.parentPort.postMessage({ id, progress })
      const result = await jobs[type](payload, sendProgress)
      process.parentPort.postMessage({ id, result })
    } catch (err) {
      process.parentPort.postMessage({ id, error: err.message })
    }
  })
})