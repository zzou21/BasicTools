/* renderer functions and logic for the image compressor & resizer tool */

window.addEventListener('DOMContentLoaded', () => {

  const selectFilesBtn     = document.getElementById('selectFilesBtn')
  const clearFilesBtn      = document.getElementById('clearFilesBtn')
  const adjustSection      = document.getElementById('adjustSection')
  const imageList          = document.getElementById('imageList')
  const summaryLabel       = document.getElementById('summaryLabel')
  const selectOutputDirBtn = document.getElementById('selectOutputDirBtn')
  const outputDirLabel     = document.getElementById('outputDirLabel')
  const progressSection    = document.getElementById('progressSection')
  const progressFill       = document.getElementById('progressFill')
  const progressLabel      = document.getElementById('progressLabel')
  const saveBtn            = document.getElementById('saveBtn')
  const resultsSection     = document.getElementById('resultsSection')
  const resultsLabel       = document.getElementById('resultsLabel')
  const openOutputDirBtn   = document.getElementById('openOutputDirBtn')

  const viewer             = document.getElementById('viewer')
  const viewerPrevBtn      = document.getElementById('viewerPrevBtn')
  const viewerNextBtn      = document.getElementById('viewerNextBtn')
  const viewerName         = document.getElementById('viewerName')
  const viewerOriginalBtn  = document.getElementById('viewerOriginalBtn')
  const viewerResultBtn    = document.getElementById('viewerResultBtn')
  const viewerZoomBtn      = document.getElementById('viewerZoomBtn')
  const viewerCloseBtn     = document.getElementById('viewerCloseBtn')
  const viewerStage        = document.getElementById('viewerStage')
  const viewerImg          = document.getElementById('viewerImg')
  const viewerStatus       = document.getElementById('viewerStatus')
  const viewerInfo         = document.getElementById('viewerInfo')

  const shortcutBtns       = document.querySelectorAll('.shortcut-btn')

  // states
  let items       = []      // one object per selected image (see createItem)
  let outputDir   = null
  let defaultDirs = {}
  let saving      = false

  let viewerIndex = -1
  let viewerMode  = 'original'   // 'original' or 'result'
  let viewerReq   = 0            // ignore previews that arrive after the user moved on

  // work queues
  // Loading a photo (thumbnail + size) is quick, so it has its own line and
  // never waits behind the slow work.
  let loadQueue = Promise.resolve()
  function enqueueLoad(job) {
    const run = loadQueue.then(job)
    loadQueue = run.catch(() => {})
    return run
  }

  // Slow work (estimates, previews, saving) runs one job at a time in the
  // background worker. Jobs for what the user is doing right now ('urgent')
  // go before the estimates queued when photos were added ('background').
  const slowJobs = { urgent: [], background: [] }
  let slowJobRunning = false

  function enqueue(job, priority = 'urgent') {
    return new Promise((resolve, reject) => {
      slowJobs[priority].push({ job, resolve, reject })
      runNextSlowJob()
    })
  }

  async function runNextSlowJob() {
    if (slowJobRunning) return
    const next = slowJobs.urgent.shift() || slowJobs.background.shift()
    if (!next) return

    slowJobRunning = true
    try {
      next.resolve(await next.job())
    } catch (err) {
      next.reject(err)
    } finally {
      slowJobRunning = false
      runNextSlowJob()
    }
  }

  // helper functions
  function getFileName(filePath) {
    return filePath.split(/[\\/]/).pop()
  }

  function getFileStem(fileName) {
    return fileName.includes('.') ? fileName.substring(0, fileName.lastIndexOf('.')) : fileName
  }

  function getExt(fileName) {
    return fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : ''
  }

  function formatBytes(bytes) {
    if (bytes == null) return '?'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1)} MB`
  }

  function percentChange(before, after) {
    if (!before) return ''
    const change = Math.round((1 - after / before) * 100)
    if (change > 0) return `${change}% smaller`
    if (change < 0) return `${-change}% larger`
    return 'about the same'
  }

  // create an element with an optional class and text
  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }

  function option(value, label) {
    const node = el('option', null, label)
    node.value = value
    return node
  }

  // one image and its settings
  function createItem(filePath) {
    const fileName = getFileName(filePath)
    const ext = getExt(fileName)
    return {
      filePath,
      fileName,
      sourceType: ext === 'jpg' ? 'jpeg' : ext,   // jpeg, png, heic, heif
      size: null,
      width: null,
      height: null,
      loaded: false,
      loadError: null,

      format: ext === 'png' ? 'png' : 'jpeg',     // HEIC is saved as JPEG by default
      quality: 80,
      resizeMode: 'none',                          // 'none', 'percent', 'custom'
      percent: 50,
      customW: null,
      customH: null,
      keepRatio: true,
      outputName: `${getFileStem(fileName)}_compressed`,

      estimate: null,       // estimated bytes
      estimateReq: 0,
      estimateTimer: null,
      els: {},
    }
  }

  function customSizeValid(item) {
    return item.customW >= 1 && item.customH >= 1
  }

  // final width/height, only for showing on the page
  // null if the custom size is incomplete or the photo's size isn't known yet
  function targetSize(item) {
    if (item.resizeMode === 'custom') {
      return customSizeValid(item) ? { width: item.customW, height: item.customH } : null
    }
    if (!item.width || !item.height) return null
    if (item.resizeMode === 'percent') {
      return {
        width:  Math.max(1, Math.round(item.width  * item.percent / 100)),
        height: Math.max(1, Math.round(item.height * item.percent / 100)),
      }
    }
    return { width: item.width, height: item.height }
  }

  // what the backend needs; it works out the pixel size from the decoded photo
  // null only when the custom width/height is incomplete
  function settingsFor(item) {
    let resize = { mode: 'none' }
    if (item.resizeMode === 'percent') {
      resize = { mode: 'percent', percent: item.percent }
    } else if (item.resizeMode === 'custom') {
      if (!customSizeValid(item)) return null
      resize = { mode: 'custom', width: item.customW, height: item.customH }
    }
    return { format: item.format, quality: item.quality, resize }
  }

  function metaText(item) {
    const type = item.sourceType.toUpperCase()
    if (!item.width || !item.height) {
      return `${type}. ${formatBytes(item.size)}. measuring pixel size...`
    }
    return `${type}. ${item.width} x ${item.height} pixels. ${formatBytes(item.size)}`
  }

  // the backend reports the real size every time it decodes a photo.
  // Use it to fill in a size that wasn't known yet (HEIC) or to correct a wrong guess.
  // Returns true if the custom width/height changed, so the estimate must run again.
  function applySourceSize(item, width, height) {
    if (!width || !height || (item.width === width && item.height === height)) return false

    const oldW = item.width
    const oldH = item.height
    item.width  = width
    item.height = height

    const beforeW = item.customW
    const beforeH = item.customH

    if (!item.customW && !item.customH) {
      // nothing typed yet: start from the original size
      item.customW = width
      item.customH = height
    } else if (oldW == null) {
      // first measurement: keep what the user typed, fill in the other side
      if (item.keepRatio && item.customW && !item.customH) {
        item.customH = Math.max(1, Math.round(item.customW * height / width))
      } else if (item.keepRatio && item.customH && !item.customW) {
        item.customW = Math.max(1, Math.round(item.customH * width / height))
      }
    } else if (item.customW === oldW && item.customH === oldH) {
      // the custom size was still the old (wrong) original size
      item.customW = width
      item.customH = height
    } else if (item.keepRatio && item.customW) {
      item.customH = Math.max(1, Math.round(item.customW * height / width))
    }

    const customChanged = item.customW !== beforeW || item.customH !== beforeH
    item.els.customW.value = item.customW ?? ''
    item.els.customH.value = item.customH ?? ''

    item.els.meta.textContent = metaText(item)
    updateCard(item)
    updateSaveBtn()
    return customChanged && item.resizeMode === 'custom'
  }
  // build the card for one image
  function createCard(item) {
    const els = item.els
    const li = el('li', 'image-card')
    els.card = li

    // thumbnail, click to enlarge
    els.thumbBtn = el('button', 'image-card__thumb')
    els.thumbBtn.title = 'Click to see this photo in full size'
    els.thumbBtn.disabled = true
    els.thumbImg = el('img', 'hidden')
    els.thumbImg.alt = item.fileName
    els.thumbText = el('span', null, 'Loading...')
    els.thumbBtn.append(els.thumbImg, els.thumbText)
    els.thumbBtn.addEventListener('click', () => openViewer(items.indexOf(item)))

    const body = el('div', 'image-card__body')

    // file name + remove button
    const head = el('div', 'image-card__head')
    const name = el('span', 'image-card__name', item.fileName)
    name.title = item.filePath
    const removeBtn = el('button', 'image-card__remove', '✕')
    removeBtn.title = 'Remove this photo'
    removeBtn.addEventListener('click', () => removeItem(item))
    head.append(name, removeBtn)

    els.meta = el('p', 'image-card__meta', 'Reading image...')

    // file type
    const formatRow = el('div', 'setting')
    els.format = el('select', 'select-input')
    els.format.append(option('jpeg', 'JPEG (smallest files)'), option('png', 'PNG (no quality loss)'))
    els.format.value = item.format
    els.format.addEventListener('change', () => {
      item.format = els.format.value
      settingsChanged(item)
    })
    formatRow.append(el('span', 'setting__label', 'Save as'), els.format)

    // quality (JPEG only)
    els.qualityRow = el('div', 'setting')
    els.quality = el('input', 'setting__range')
    els.quality.type = 'range'
    els.quality.min = 10
    els.quality.max = 100
    els.quality.step = 1
    els.quality.value = item.quality
    els.qualityValue = el('span', 'setting__value', String(item.quality))
    els.quality.addEventListener('input', () => {
      item.quality = Number(els.quality.value)
      els.qualityValue.textContent = String(item.quality)
      settingsChanged(item)
    })
    els.qualityRow.append(el('span', 'setting__label', 'Quality'), els.quality, els.qualityValue)

    els.formatNote = el('p', 'setting__note')

    // resize
    const resizeRow = el('div', 'setting')
    els.resizeMode = el('select', 'select-input')
    els.resizeMode.append(
      option('none', 'Keep original size'),
      option('percent', 'Scale by percentage'),
      option('custom', 'Set width and height'),
    )
    els.resizeMode.addEventListener('change', () => {
      item.resizeMode = els.resizeMode.value
      settingsChanged(item)
    })
    resizeRow.append(el('span', 'setting__label', 'Size'), els.resizeMode)

    // resize by percentage
    els.percentRow = el('div', 'setting')
    els.percent = el('input', 'setting__range')
    els.percent.type = 'range'
    els.percent.min = 5
    els.percent.max = 100
    els.percent.step = 5
    els.percent.value = item.percent
    els.percentValue = el('span', 'setting__value', `${item.percent}%`)
    els.percent.addEventListener('input', () => {
      item.percent = Number(els.percent.value)
      els.percentValue.textContent = `${item.percent}%`
      settingsChanged(item)
    })
    els.percentRow.append(el('span', 'setting__label', 'Scale'), els.percent, els.percentValue)

    // resize to a custom width and height
    els.customRow = el('div', 'setting')
    els.customW = el('input', 'text-input text-input--size')
    els.customH = el('input', 'text-input text-input--size')
    for (const input of [els.customW, els.customH]) {
      input.type = 'number'
      input.min = 1
      input.step = 1
    }
    els.customW.title = 'Width in pixels'
    els.customH.title = 'Height in pixels'
    els.customW.addEventListener('input', () => {
      item.customW = parseInt(els.customW.value, 10) || null
      if (item.keepRatio && item.customW && item.width) {
        item.customH = Math.max(1, Math.round(item.customW * item.height / item.width))
        els.customH.value = item.customH
      }
      settingsChanged(item)
    })
    els.customH.addEventListener('input', () => {
      item.customH = parseInt(els.customH.value, 10) || null
      if (item.keepRatio && item.customH && item.width) {
        item.customW = Math.max(1, Math.round(item.customH * item.width / item.height))
        els.customW.value = item.customW
      }
      settingsChanged(item)
    })

    const ratioLabel = el('label', 'setting__check')
    els.keepRatio = el('input')
    els.keepRatio.type = 'checkbox'
    els.keepRatio.checked = item.keepRatio
    els.keepRatio.addEventListener('change', () => {
      item.keepRatio = els.keepRatio.checked
      // snap the height back to the original shape when turning this on
      if (item.keepRatio && item.customW && item.width) {
        item.customH = Math.max(1, Math.round(item.customW * item.height / item.width))
        els.customH.value = item.customH
        settingsChanged(item)
      }
    })
    ratioLabel.append(els.keepRatio, document.createTextNode('Keep shape'))
    ratioLabel.title = 'Keep the original width-to-height ratio so the photo is not stretched'

    els.customRow.append(
      el('span', 'setting__label', 'W x H'),
      els.customW, el('span', 'setting__ext', 'x'), els.customH,
      ratioLabel,
    )

    els.sizeNote = el('p', 'setting__note')

    // output file name
    const nameRow = el('div', 'setting')
    els.outputName = el('input', 'text-input')
    els.outputName.type = 'text'
    els.outputName.value = item.outputName
    els.outputName.placeholder = 'New file name'
    els.outputName.addEventListener('input', () => {
      item.outputName = els.outputName.value
    })
    els.outputExt = el('span', 'setting__ext')
    nameRow.append(el('span', 'setting__label', 'File name'), els.outputName, els.outputExt)

    // estimate
    els.estimate = el('p', 'image-card__estimate', 'Estimated size: waiting...')

    // all the settings, hidden if the image can't be opened
    els.controls = el('div', 'image-card__controls')
    els.controls.append(
      formatRow, els.qualityRow, els.formatNote,
      resizeRow, els.percentRow, els.customRow, els.sizeNote,
      nameRow,
    )

    body.append(head, els.meta, els.controls, els.estimate)
    li.append(els.thumbBtn, body)

    setCardEnabled(item, false)
    updateCard(item)
    return li
  }

  function setCardEnabled(item, enabled) {
    const { format, quality, resizeMode, percent, customW, customH, keepRatio, outputName } = item.els
    for (const input of [format, quality, resizeMode, percent, customW, customH, keepRatio, outputName]) {
      input.disabled = !enabled
    }
  }

  // show/hide the rows that apply and refresh the small notes
  function updateCard(item) {
    const els = item.els

    els.qualityRow.classList.toggle('hidden', item.format !== 'jpeg')
    els.percentRow.classList.toggle('hidden', item.resizeMode !== 'percent')
    els.customRow.classList.toggle('hidden', item.resizeMode !== 'custom')
    els.outputExt.textContent = item.format === 'png' ? '.png' : '.jpg'

    // notes about the file type
    let formatNote = ''
    if (item.format === 'png') {
      formatNote = 'PNG keeps every detail, so its quality cannot be lowered. To get a smaller file, make the photo smaller or save it as JPEG.'
    } else if (item.sourceType === 'png') {
      formatNote = 'Transparent areas (if any) will become white in a JPEG.'
    } else if (item.sourceType === 'heic' || item.sourceType === 'heif') {
      formatNote = 'HEIC photos are saved as JPEG or PNG so they open on any computer.'
    }
    els.formatNote.textContent = formatNote
    els.formatNote.classList.toggle('hidden', !formatNote)

    // notes about the size
    let sizeNote = ''
    let warn = false
    const size = targetSize(item)
    if (item.loaded && item.resizeMode !== 'none') {
      if (item.resizeMode === 'custom' && !size) {
        sizeNote = item.width
          ? 'Enter both a width and a height.'
          : 'Measuring the photo... you can type a width and height now.'
        warn = !!item.width
      } else if (!size) {
        sizeNote = `New size: ${item.percent}% of the original.`
      } else if (!item.width) {
        sizeNote = `New size: ${size.width} x ${size.height} pixels.`
      } else {
        sizeNote = `New size: ${size.width} x ${size.height} pixels.`
        if (size.width > item.width || size.height > item.height) {
          sizeNote += ' This is larger than the original, so the photo may look blurry.'
          warn = true
        }
      }
    }
    els.sizeNote.textContent = sizeNote
    els.sizeNote.classList.toggle('setting__note--warn', warn)
    els.sizeNote.classList.toggle('hidden', !sizeNote)
  }

  function renderEstimate(item, text, bold) {
    const els = item.els
    els.estimate.textContent = ''
    if (bold == null) {
      els.estimate.textContent = text
      return
    }
    els.estimate.append(document.createTextNode(text), el('b', null, bold.value), document.createTextNode(bold.after))
  }

  // estimated file size
  // Runs 0.4 seconds after the user stops changing a setting, so dragging a
  // slider does not start dozens of estimates.
  function settingsChanged(item) {
    updateCard(item)
    scheduleEstimate(item)
    resultsSection.classList.add('hidden')
    updateSaveBtn()
  }

  function scheduleEstimate(item, priority = 'urgent') {
    clearTimeout(item.estimateTimer)
    const req = ++item.estimateReq
    item.estimate = null
    updateSummary()

    if (!item.loaded) return
    if (!settingsFor(item)) {
      renderEstimate(item, 'Estimated size: enter a width and height first.')
      // a HEIC photo is measured by its first estimate; if no estimate can run yet,
      // measure it on its own so "Keep shape" can fill in the other side
      if (!item.width) enqueue(() => measureItem(item, req))
      return
    }

    renderEstimate(item, 'Estimating file size...')
    item.estimateTimer = setTimeout(() => {
      enqueue(() => runEstimate(item, req), priority)
    }, 400)
  }

  async function runEstimate(item, req) {
    if (req !== item.estimateReq || !items.includes(item)) return   // settings changed again, or removed
    const settings = settingsFor(item)
    if (!settings) return

    const result = await window.compressorApi.estimate(item.filePath, settings)
    if (req !== item.estimateReq) return

    if (!result.success) {
      renderEstimate(item, `Could not estimate the size: ${result.error}`)
      return
    }

    // first decode: fill in or correct the photo's pixel size
    if (applySourceSize(item, result.sourceWidth, result.sourceHeight)) {
      scheduleEstimate(item)   // the custom size changed, so this estimate is out of date
      return
    }

    item.estimate = result.bytes
    renderEstimate(item, `Original: ${formatBytes(item.size)}. Estimated: `, {
      value: formatBytes(result.bytes),
      after: ` (${percentChange(item.size, result.bytes)})`,
    })
    updateSummary()
  }

  async function measureItem(item, req) {
    if (req !== item.estimateReq || !items.includes(item) || item.width) return
    const result = await window.compressorApi.measure(item.filePath)
    if (!items.includes(item)) return

    if (!result.success) {
      renderEstimate(item, `Could not read this photo: ${result.error}`)
      return
    }
    applySourceSize(item, result.width, result.height)
    if (settingsFor(item)) scheduleEstimate(item)
  }

  // total at the bottom of the list
  function updateSummary() {
    const ready = items.filter(item => item.loaded)
    if (ready.length === 0) {
      summaryLabel.textContent = ''
      return
    }
    const done = ready.filter(item => item.estimate != null)
    const before = done.reduce((sum, item) => sum + item.size, 0)
    const after  = done.reduce((sum, item) => sum + item.estimate, 0)

    const skipped = items.filter(item => item.loadError).length
    const count = `${ready.length} image${ready.length !== 1 ? 's' : ''}` +
      (skipped ? ` (${skipped} skipped)` : '')
    if (done.length === 0) {
      summaryLabel.textContent = `${count}. Estimating...`
    } else if (done.length < ready.length) {
      summaryLabel.textContent = `${count}. Estimated so far: ${formatBytes(before)} → ${formatBytes(after)} (still estimating the rest)`
    } else {
      summaryLabel.textContent = `${count}. Total: from ${formatBytes(before)} to about ${formatBytes(after)} (${percentChange(before, after)})`
    }
  }

  // load size, dimensions and thumbnail
  // The estimate is only queued here, so every thumbnail appears before the
  // slower estimates start.
  function loadItem(item) {
    enqueueLoad(async () => {
      if (!items.includes(item)) return
      const info = await window.compressorApi.loadInfo(item.filePath)
      const els = item.els

      if (!info.success) {
        item.loadError = info.error
        els.thumbText.textContent = 'Preview unavailable'
        els.meta.textContent = `This image could not be opened: ${info.error}`
        els.controls.classList.add('hidden')
        renderEstimate(item, 'This image will be skipped. You can remove it with ✕.')
        updateSummary()
        updateSaveBtn()
        return
      }

      // width/height are null for HEIC until the first estimate measures them
      item.loaded  = true
      item.size    = info.size
      item.width   = info.width
      item.height  = info.height
      item.customW = info.width
      item.customH = info.height
      els.customW.value = info.width ?? ''
      els.customH.value = info.height ?? ''

      els.thumbImg.src = info.thumb
      els.thumbImg.classList.remove('hidden')
      els.thumbText.textContent = 'Click to compare original to new photo'
      els.thumbBtn.disabled = false
      els.meta.textContent = metaText(item)

      setCardEnabled(item, true)
      updateCard(item)
      updateSaveBtn()
      scheduleEstimate(item, 'background')
    })
  }

  // adding and removing images
  function addFiles(filePaths) {
    const known = new Set(items.map(item => item.filePath))
    const newItems = filePaths.filter(p => !known.has(p)).map(createItem)
    if (newItems.length === 0) return

    items = [...items, ...newItems]
    newItems.forEach(item => imageList.appendChild(createCard(item)))
    newItems.forEach(loadItem)

    adjustSection.classList.remove('hidden')
    clearFilesBtn.disabled = false
    resultsSection.classList.add('hidden')
    updateSummary()
    updateSaveBtn()
  }

  function removeItem(item) {
    item.estimateReq++               // cancel a pending estimate
    clearTimeout(item.estimateTimer)
    items = items.filter(other => other !== item)
    item.els.card.remove()

    if (items.length === 0) {
      adjustSection.classList.add('hidden')
      clearFilesBtn.disabled = true
    }
    resultsSection.classList.add('hidden')
    updateSummary()
    updateSaveBtn()
  }

  function clearItems() {
    items.forEach(item => {
      item.estimateReq++
      clearTimeout(item.estimateTimer)
    })
    items = []
    imageList.innerHTML = ''
    adjustSection.classList.add('hidden')
    clearFilesBtn.disabled = true
    resultsSection.classList.add('hidden')
    progressSection.classList.add('hidden')
    updateSummary()
    updateSaveBtn()
  }

  // save location
  function setOutputDir(dir) {
    if (!dir) return
    outputDir = dir
    outputDirLabel.textContent = dir
    outputDirLabel.title = dir   // full path on hover
    shortcutBtns.forEach(btn => {
      btn.classList.toggle('is-active', defaultDirs[btn.dataset.dir] === dir)
    })
    resultsSection.classList.add('hidden')
    updateSaveBtn()
  }

  function updateSaveBtn() {
    const ready = items.filter(item => item.loaded)
    const allSizesValid = ready.every(item => settingsFor(item))
    saveBtn.disabled = saving || ready.length === 0 || !outputDir || !allSizesValid
  }

  // save
  async function saveImages() {
    if (!items.some(item => item.loaded && settingsFor(item)) || !outputDir) return

    saving = true
    updateSaveBtn()
    saveBtn.textContent = 'Saving...'
    progressSection.classList.remove('hidden')
    resultsSection.classList.add('hidden')
    progressFill.style.width = '0%'
    progressLabel.textContent = 'Starting...'

    const savedTo = outputDir
    let total = 0

    // saving goes ahead of the background estimates; the settings are read when
    // the job starts, so changes made while waiting are included
    const results = await enqueue(() => {
      const payload = items
        .filter(item => item.loaded && settingsFor(item))
        .map(item => ({
          filePath: item.filePath,
          settings: settingsFor(item),
          outputName: item.outputName,
        }))
      total = payload.length
      return window.compressorApi.save({ items: payload, outputDir: savedTo })
    })

    const saved  = results.successful.length
    let message = `Saved ${saved} of ${total} image${total !== 1 ? 's' : ''}.`
    if (saved > 0) {
      message += ` Total size: ${formatBytes(results.originalBytes)} → ${formatBytes(results.savedBytes)} (${percentChange(results.originalBytes, results.savedBytes)}).`
    }
    if (results.failed.length > 0) {
      message += ` Failed: ${results.failed.map(f => f.file).join(', ')}`
    }
    resultsLabel.textContent = message
    resultsSection.classList.remove('hidden')
    progressSection.classList.add('hidden')

    saving = false
    saveBtn.textContent = 'Compress & Save Images'
    updateSaveBtn()
  }

  // enlarged view
  function openViewer(index) {
    if (index < 0 || !items[index] || !items[index].loaded) return
    viewerIndex = index
    viewerMode = 'original'
    setZoom(false)
    viewer.classList.remove('hidden')
    document.body.classList.add('viewer-open')
    loadViewer()
  }

  function closeViewer() {
    viewerReq++
    viewer.classList.add('hidden')
    document.body.classList.remove('viewer-open')
    viewerImg.removeAttribute('src')   // free the memory of the big image
    viewerImg.classList.add('hidden')
    const item = items[viewerIndex]
    if (item) item.els.thumbBtn.focus()
    viewerIndex = -1
  }

  function stepViewer(direction) {
    // skip images that could not be opened
    let index = viewerIndex + direction
    while (items[index] && !items[index].loaded) index += direction
    if (!items[index]) return
    viewerIndex = index
    setZoom(false)
    loadViewer()
  }

  function hasLoadedItem(from, direction) {
    for (let i = from + direction; items[i]; i += direction) {
      if (items[i].loaded) return true
    }
    return false
  }

  function setZoom(zoomed) {
    viewerStage.classList.toggle('is-zoomed', zoomed)
    viewerZoomBtn.textContent = zoomed ? 'Fit to window' : 'Actual size'
    viewerStage.scrollTop = 0
    viewerStage.scrollLeft = 0
  }

  async function loadViewer() {
    const item = items[viewerIndex]
    if (!item) return

    viewerName.textContent = `${item.fileName}  (${viewerIndex + 1} of ${items.length})`
    viewerName.title = item.filePath
    viewerPrevBtn.disabled = !hasLoadedItem(viewerIndex, -1)
    viewerNextBtn.disabled = !hasLoadedItem(viewerIndex, 1)
    viewerOriginalBtn.classList.toggle('is-active', viewerMode === 'original')
    viewerResultBtn.classList.toggle('is-active', viewerMode === 'result')

    viewerImg.classList.add('hidden')
    viewerStatus.classList.remove('hidden')
    viewerInfo.textContent = ''

    const settings = viewerMode === 'result' ? settingsFor(item) : null
    if (viewerMode === 'result' && !settings) {
      viewerStatus.textContent = 'Enter a width and height for this photo first.'
      return
    }
    viewerStatus.textContent = viewerMode === 'result'
      ? 'Applying your settings... (large photos can take a few seconds)'
      : 'Loading...'

    const req = ++viewerReq
    const result = await enqueue(() => window.compressorApi.preview(item.filePath, settings))
    if (req !== viewerReq) return

    if (!result.success) {
      viewerStatus.textContent = `Preview unavailable: ${result.error}`
      return
    }

    viewerImg.src = result.dataUrl
    viewerImg.classList.remove('hidden')
    viewerStatus.classList.add('hidden')

    // the preview decoded the photo, so its real size is known now
    if (applySourceSize(item, result.sourceWidth, result.sourceHeight)) scheduleEstimate(item)

    if (viewerMode === 'original') {
      viewerInfo.textContent = `Original. ${result.sourceWidth} x ${result.sourceHeight} pixels. ${formatBytes(item.size)}`
    } else {
      const quality = settings.format === 'jpeg' ? ` at quality ${settings.quality}` : ''
      viewerInfo.textContent = `With your settings. ${settings.format.toUpperCase()}${quality}. ${result.width} x ${result.height} pixels. ${formatBytes(result.bytes)}`
    }
  }

  // listeners
  selectFilesBtn.addEventListener('click', async () => {
    const files = await window.compressorApi.selectFiles()
    if (files.length === 0) return
    addFiles(files)
  })

  clearFilesBtn.addEventListener('click', clearItems)

  selectOutputDirBtn.addEventListener('click', async () => {
    setOutputDir(await window.compressorApi.selectOutputDir())
  })

  shortcutBtns.forEach(btn => {
    btn.addEventListener('click', () => setOutputDir(defaultDirs[btn.dataset.dir]))
  })

  // start with Desktop as the save location
  window.api.getDefaultDirs().then(dirs => {
    defaultDirs = dirs
    setOutputDir(dirs.desktop)
  })

  saveBtn.addEventListener('click', saveImages)

  openOutputDirBtn.addEventListener('click', () => {
    if (outputDir) window.compressorApi.openOutputDir(outputDir)
  })

  window.compressorApi.onProgress(({ current, total, percent }) => {
    progressFill.style.width  = `${percent}%`
    progressLabel.textContent = `Saving ${current} of ${total}...`
  })

  viewerCloseBtn.addEventListener('click', closeViewer)
  viewerPrevBtn.addEventListener('click', () => stepViewer(-1))
  viewerNextBtn.addEventListener('click', () => stepViewer(1))
  viewerZoomBtn.addEventListener('click', () => setZoom(!viewerStage.classList.contains('is-zoomed')))
  viewerImg.addEventListener('click', () => setZoom(!viewerStage.classList.contains('is-zoomed')))

  viewerOriginalBtn.addEventListener('click', () => {
    if (viewerMode === 'original') return
    viewerMode = 'original'
    loadViewer()
  })
  viewerResultBtn.addEventListener('click', () => {
    if (viewerMode === 'result') return
    viewerMode = 'result'
    loadViewer()
  })

  document.addEventListener('keydown', (e) => {
    if (viewer.classList.contains('hidden')) return
    if (e.key === 'Escape') closeViewer()
    else if (e.key === 'ArrowLeft') stepViewer(-1)
    else if (e.key === 'ArrowRight') stepViewer(1)
  })

  // back to home page
  document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      window.api.openTool(btn.getAttribute('data-tool'))
    })
  })

})