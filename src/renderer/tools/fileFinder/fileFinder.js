/* file finder */

window.addEventListener('DOMContentLoaded', () => {


  const selectDirBtn   = document.getElementById('selectDirBtn')
  const selectedDir    = document.getElementById('selectedDir')
  const searchInput    = document.getElementById('searchInput')
  const searchBtn      = document.getElementById('searchBtn')
  const resultsSection = document.getElementById('resultsSection')
  const resultsCount   = document.getElementById('resultsCount')
  const resultsList    = document.getElementById('resultsList')
  const actionsRow     = document.getElementById('actionsRow')
  const openAllBtn     = document.getElementById('openAllBtn')
  const newSearchBtn   = document.getElementById('newSearchBtn')
  const changeDirBtn   = document.getElementById('changeDirBtn')

  let currentResults = []
  let currentDirectory = null

  // helper functions:
  function getFileName(filePath, dirPath) {
    // returns two constants 
    const relativePath = filePath.slice(dirPath.length);
    const parts = relativePath.split(/[\\/]/).filter(Boolean);
    const fileName = parts.pop();
    const subFolderString = parts.length > 0 ? parts.join("/") : "/";
    return { subFolderString, fileName };
  }
    
  let defaultDirs = {}
  const shortcutBtns = document.querySelectorAll('.shortcut-btn')

  function setDirectory(dirPath) {
    if (!dirPath) return

    currentDirectory = dirPath
    selectedDir.textContent = "Searching in directory: "+ dirPath
    selectedDir.title = dirPath
    searchInput.disabled = false
    searchBtn.disabled = false
    resetResults()
    searchInput.focus()

    // highlight the shortcut that matches the current folder, if any
    shortcutBtns.forEach(btn => {
      btn.classList.toggle('is-active', defaultDirs[btn.dataset.dir] === dirPath)
    })
  }

  async function selectDirectory() {
    const dirPath = await window.api.selectDirectory()
    setDirectory(dirPath)
  }
    
  shortcutBtns.forEach(btn => {
    btn.addEventListener('click', () => setDirectory(defaultDirs[btn.dataset.dir]))
  })

  // start on the Desktop
  window.api.getDefaultDirs().then(dirs => {
    defaultDirs = dirs
    setDirectory(dirs.desktop)
  })

  async function performSearch() {
    const term = searchInput.value.trim()
    if (!term) return

    const dirPath = currentDirectory
    resultsCount.textContent = 'Searching... (larger folders might take longer to search)'
    resultsSection.style.display = 'block'
    resultsList.innerHTML = ''
    actionsRow.style.display = 'none'

    currentResults = await window.api.searchFiles(dirPath, term)

    resultsCount.textContent = `${currentResults.length} result${currentResults.length !== 1 ? 's' : ''} found in ${currentDirectory}`

    if (currentResults.length === 0) {
      actionsRow.style.display = 'flex'
      return
    }

    // Render result items
    currentResults.forEach((filePath, index) => {
      const li = document.createElement('li')
      const {subFolderString, fileName} = getFileName(filePath, dirPath)
      li.className = 'result-item'
      li.innerHTML = `
        <span class="result-item__path" title="${filePath}"><b>Subfolder:</b> ${subFolderString}</span>
        <span class="result-item__path" title="${filePath}"><b>File name:</b> ${fileName}</span>
        <button class="result-item__open" data-index="${index}">Open</button>
      `
      resultsList.appendChild(li)
    })

    // Wire up individual open buttons
    resultsList.querySelectorAll('.result-item__open').forEach(btn => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.getAttribute('data-index'))
        window.api.openFile(currentResults[index])
      })
    })

    actionsRow.style.display = 'flex'
  }

  // reset results
  function resetResults() {
    currentResults = []
    resultsList.innerHTML = ''
    resultsCount.textContent = ''
    resultsSection.style.display = 'none'
    actionsRow.style.display = 'none'
    searchInput.value = ''
  }

  // listeners
  selectDirBtn.addEventListener('click', selectDirectory)
  changeDirBtn.addEventListener('click', selectDirectory)
  newSearchBtn.addEventListener('click', () => {
    resetResults()
    searchInput.focus()
  })
  openAllBtn.addEventListener('click', () => {
    currentResults.forEach(filePath => window.api.openFile(filePath))
  })
  searchBtn.addEventListener('click', performSearch)
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') performSearch()
  })

  //back button to go back to home page
  document.querySelectorAll('.tool-btn[data-tool]').forEach(button => {
    button.addEventListener('click', () => {
      window.api.openTool(button.getAttribute('data-tool'))
    })
  })

})