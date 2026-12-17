import { libraryContext } from '../shared/collector-db.mjs';
import { projectNames } from '../shared/library.mjs';
const badgeEl = document.getElementById('state-badge');
const pageHostEl = document.getElementById('page-host');
const folderNameEl = document.getElementById('folder-name');
const folderHintEl = document.getElementById('folder-hint');
const guidanceEl = document.getElementById('guidance');
const messageEl = document.getElementById('message');
const noteEl = document.getElementById('note');
const tagsEl = document.getElementById('tags');
const projectEl = document.getElementById('project');
const noteFieldsEl = document.getElementById('note-fields');
const likedAspects = ['colors', 'typography', 'layout', 'spacing', 'imagery', 'motion', 'interactions', 'details'];
const tasteInputs = likedAspects.map(aspect => document.getElementById(`like-${aspect}`));
const startBtn = document.getElementById('start');
const stopBtn = document.getElementById('stop');
const manualModeEl = document.getElementById('mode-manual');
const autoModeEl = document.getElementById('mode-auto');
const selectionKindEl = document.getElementById('kind-selection');
const pageKindEl = document.getElementById('kind-page');
const rectangleEl = document.getElementById('selection-rectangle');
const elementsEl = document.getElementById('selection-elements');
const pickDirBtn = document.getElementById('pick-dir');
const helpToggleBtn = document.getElementById('help-toggle');
const helpBackBtn = document.getElementById('help-back');
const helpView = document.getElementById('help-view');
const captureView = document.getElementById('capture-view');
function showHelp(open) {
  helpView.hidden = !open;
  if (open) void showLastResult();
  captureView.hidden = open;
  helpToggleBtn.setAttribute('aria-expanded', String(open));
  (open ? document.getElementById('help-heading') : helpToggleBtn).focus();
}
helpToggleBtn.addEventListener('click', () => showHelp(helpView.hidden));
helpBackBtn.addEventListener('click', () => showHelp(false));
helpView.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    showHelp(false);
  }
});


let stopShortcut = '';
chrome.commands?.getAll().then(commands => {
  stopShortcut = commands.find(c => c.name === 'stop-recording')?.shortcut || '';
  render();
}).catch(() => {});
async function showLastResult() {
  const panel = document.getElementById('last-result');
  panel.hidden = true;
  const scope = libraryScope, key = 'last-result:' + scope;
  if (!chrome.storage.session) return;
  try {
    const info = (await chrome.storage.session.get(key))[key];
    if (!info || scope !== libraryScope) return;
    const time = new Date(info.savedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
    document.getElementById('last-label').textContent = info.mode + ' saved · ' + time + (info.warnings.length ? ' · Check files' : '');
    document.getElementById('last-details').textContent = info.warnings.join('\n') || 'All requested files were saved.';
    panel.open = Boolean(info.warnings.length);
    panel.hidden = false;
  } catch { /* History expires with this Chrome session. */ }
}

let activeTab = null;
let folderHandle = null;
let folderPermission = 'prompt';
let folderUnavailable = false;
let capture = null;
let statusUnavailable = false;
let loading = true;
let busy = false;
let busyAction = null;
let folderChosen = false;
let draftKey = null, libraryScope = '';
async function loadForm(scope) {
  libraryScope = scope;
  document.getElementById('project-options').replaceChildren?.();
  document.getElementById('last-result').hidden = true;
  if (!helpView.hidden) void showLastResult();
  if (!activeTab || !isRecordableUrl(activeTab.url)) return;
  draftKey = 'capture-draft:' + (scope ? scope + ':' : '') + activeTab.url;
  const key = draftKey;
  restoreDraft({schema_version:1});
  const stored = await chrome.storage.local.get(key);
  if (draftKey === key) restoreDraft(stored[key]);
}
const libraryChannel = new BroadcastChannel('site-dossier-library-folder');
libraryChannel.onmessage=async()=>{
  if(loading||busy||capture)return;
  try {
    const { handle:next, scope }=await libraryContext();
    if(loading||busy||capture)return;
    folderHandle=next;folderUnavailable=false;
    if (scope !== libraryScope) {
      loading=true; render();
      try { await loadForm(scope); } finally { loading=false; render(); }
    }
    try {folderPermission=next?await next.queryPermission({mode:'readwrite'}):'prompt';}
    catch {folderPermission='prompt';folderUnavailable=true;}
    render();
  } catch {showError('Could not refresh the library folder. Reopen the popup.');}
};
const draftSaveError = 'Could not keep this form for later. Copy your note before closing the popup.';

render();
void initialize();

async function initialize() {
  const [tabResult, folderResult, statusResult] = await Promise.allSettled([
    chrome.tabs.query({ active: true, currentWindow: true }),
    libraryContext(),
    chrome.runtime.sendMessage({ type: 'CAPTURE_STATUS' })
  ]);

  if (tabResult.status === 'fulfilled') activeTab = tabResult.value[0] || null;
  if (folderResult.status === 'fulfilled' && !folderChosen) {
    folderHandle = folderResult.value.handle;
    libraryScope = folderResult.value.scope;
  }
  try { await loadForm(libraryScope); }
  catch { showError('Could not restore this page’s form. Reopen the popup to try again.'); }
  if (statusResult.status === 'fulfilled' && statusResult.value?.ok) {
    capture = statusResult.value.capture;
    const interruption = statusResult.value.interruption;
    if (interruption?.tabId === activeTab?.id) showError(interruption.error);
  } else {
    statusUnavailable = true;
  }
  if (folderHandle && !folderChosen) {
    try { folderPermission = await folderHandle.queryPermission({ mode: 'readwrite' }); }
    catch { folderPermission = 'prompt'; folderUnavailable = true; }
  }

  loading = false;
  if (tabResult.status === 'rejected') showError('Could not read the current tab. Reopen the popup and try again.');
  else if (folderResult.status === 'rejected') showError('Could not read the saved folder. Choose a folder again.');
  else if (statusUnavailable) showError('Could not check whether a capture is already running. Reopen the popup and try again.');
  render();
}

function restoreDraft(draft) {
  if (!draft || draft.schema_version !== 1) return;
  noteEl.value = typeof draft.note === 'string' ? draft.note : '';
  projectEl.value = typeof draft.project === 'string' ? draft.project : '';
  tagsEl.value = typeof draft.tags === 'string' ? draft.tags : '';
  for (const [index, aspect] of likedAspects.entries()) {
    tasteInputs[index].checked = Array.isArray(draft.liked_aspects) && draft.liked_aspects.includes(aspect);
  }
  selectionKindEl.checked = draft.kind === 'selection';
  pageKindEl.checked = !selectionKindEl.checked;
  manualModeEl.checked = draft.mode === 'manual';
  autoModeEl.checked = !manualModeEl.checked;
  rectangleEl.checked = draft.selection_tool === 'rectangle';
  elementsEl.checked = !rectangleEl.checked;
  noteFieldsEl.open = typeof draft.notes_open === 'boolean' ? draft.notes_open : Boolean(noteEl.value || tagsEl.value);
}

async function saveDraft() {
  if (loading || !draftKey) return;
  try {
    // Send each edit immediately: a popup can close before a debounce or unload handler runs.
    await chrome.storage.local.set({ [draftKey]: {
      schema_version: 1,
      note: noteEl.value,
      tags: tagsEl.value,
      project: projectEl.value,
      liked_aspects: likedAspects.filter((aspect, index) => tasteInputs[index].checked),
      kind: selectionKindEl.checked ? 'selection' : 'page',
      mode: manualModeEl.checked ? 'manual' : 'auto',
      selection_tool: rectangleEl.checked ? 'rectangle' : 'element',
      notes_open: noteFieldsEl.open
    } });
    if (messageEl.textContent === draftSaveError) clearError();
  } catch {
    showError(draftSaveError);
  }
}

function render() {
  const selectionMode = Boolean(selectionKindEl.checked);
  const recordable = activeTab && isRecordableUrl(activeTab.url);
  const captureActive = Boolean(capture);
  const canStart = !loading && !busy && !statusUnavailable && recordable && folderHandle && !folderUnavailable && !captureActive;

  pageHostEl.textContent = loading ? 'Checking…' : activeTab ? safeHost(activeTab.url) : 'No active tab';
  pageHostEl.title = activeTab?.title || '';

  folderNameEl.textContent = folderHandle?.name || 'No folder selected';
  folderHintEl.textContent = folderUnavailable
    ? 'Choose a folder again.'
    : folderHandle
      ? folderPermission === 'denied' ? 'Folder access was denied. Try Start again or choose another folder.' : 'Used by all capture modes. Images and notes stay together.'
      : 'Choose one folder for website captures, images and screenshots.';
  folderHintEl.hidden = !folderHintEl.textContent;
  pickDirBtn.textContent = busyAction === 'folder' ? 'Choosing…' : folderHandle ? 'Change' : 'Choose';
  pickDirBtn.title = 'Change the library folder for all capture modes';
  pickDirBtn.disabled = busy || captureActive;
  noteEl.disabled = loading || busy || captureActive || !recordable;
  tagsEl.disabled = projectEl.disabled = noteEl.disabled;
  document.getElementById('clear-form').disabled = noteEl.disabled;
  document.getElementById('form-status').textContent = projectEl.value.trim() || (tagsEl.value.trim() || noteEl.value.trim() ? 'Added' : 'Optional');
  for (const input of tasteInputs) input.disabled = noteEl.disabled;
  autoModeEl.disabled = loading || busy || captureActive;
  manualModeEl.disabled = autoModeEl.disabled;
  for (const input of [selectionKindEl, pageKindEl, rectangleEl, elementsEl]) input.disabled = autoModeEl.disabled;
  document.getElementById('page-mode').hidden = selectionMode;
  document.getElementById('selection-mode').hidden = !selectionMode;
  startBtn.disabled = !canStart;
  startBtn.hidden = captureActive;
  startBtn.textContent = busyAction === 'start' ? 'Starting…' :
    selectionMode ? rectangleEl.checked ? 'Draw a rectangle' : 'Choose elements' :
    manualModeEl.checked ? 'Start manual recording' : 'Start auto capture';
  stopBtn.hidden = !captureActive || !['recording', 'selecting'].includes(capture.phase);
  stopBtn.textContent = capture?.phase === 'selecting' ? 'Close selection' : 'Stop recording';
  stopBtn.disabled = busy;

  if (loading || busy) {
    setBadge(busyAction === 'folder' ? 'Choosing folder' :
      busyAction === 'start' ? 'Starting' : busyAction === 'stop' ? 'Stopping' : 'Checking', 'neutral');
    guidanceEl.textContent = busyAction === 'folder' ? 'Choose a local folder to save captures.' :
      busyAction === 'start' ? 'Preparing your capture…' :
      busyAction === 'stop' ? 'Stopping the recording…' : 'Checking page and folder…';
  } else if (captureActive) {
    setBadge(['processing', 'saving'].includes(capture.phase) ? 'Saving' :
      capture.phase === 'stopping' ? 'Stopping' : capture.phase === 'selecting' ? 'Selecting' : 'Recording', 'attention');
    guidanceEl.textContent = capture.phase === 'selecting' ? 'Choose and save on the page, or cancel here.' : capture.phase === 'recording'
      ? capture.mode === 'manual'
        ? 'Manual follows this tab across pages. Stop here' + (stopShortcut ? ' or use ' + stopShortcut : '') + '.'
        : 'Auto capture is active. Stop here' + (stopShortcut ? ' or use ' + stopShortcut : '') + '.'
      : ['processing', 'saving'].includes(capture.phase) ? 'Saving to your selected folder…' : 'Stopping the recording…';
  } else if (statusUnavailable) {
    setBadge('Unavailable', 'blocked');
    guidanceEl.textContent = 'Reopen the popup to check capture status.';
  } else if (!activeTab) {
    setBadge('No tab', 'blocked');
    guidanceEl.textContent = 'Open an HTTPS page and click Site Dossier again.';
  } else if (!recordable) {
    setBadge('Unavailable', 'blocked');
    guidanceEl.textContent = 'Open a regular HTTPS page or localhost to capture.';
  } else if (!folderHandle) {
    setBadge('Select folder', 'attention');
    guidanceEl.textContent = 'Choose a folder to continue. Chrome blocks Desktop itself; choose a folder inside it.';
  } else if (folderUnavailable) {
    setBadge('Folder unavailable', 'blocked');
    guidanceEl.textContent = 'Choose a folder again to continue.';
  } else if (folderPermission === 'denied') {
    setBadge('Access denied', 'blocked');
    guidanceEl.textContent = 'Try Start again, or choose another folder.';
  } else {
    setBadge('', 'neutral');
    guidanceEl.textContent = selectionMode ? 'Choose a visible area on the page, then save.' : manualModeEl.checked
      ? 'Follows this tab across sites for up to 3 minutes. Stop ' + (stopShortcut ? 'with ' + stopShortcut + ' or ' : '') + 'in this popup.'
      : 'Scrolls and saves within 3 minutes. Reopen this popup to stop early.';
  }
}

function setBadge(label, tone) {
  badgeEl.hidden = !label;
  badgeEl.textContent = label;
  badgeEl.dataset.tone = tone;
}

function showError(message) {
  messageEl.textContent = message;
  messageEl.hidden = false;
}

function clearError() {
  messageEl.textContent = '';
  messageEl.hidden = true;
}

pickDirBtn.addEventListener('click', async () => {
  busy = true;
  busyAction = 'folder';
  clearError();
  render();
  try {
    const handle = await window.showDirectoryPicker({
      mode: 'readwrite', id: 'site-dossier-local', startIn: 'downloads'
    });
    const { scope } = await libraryContext(handle);
    folderChosen = true;
    folderHandle = handle;
    folderUnavailable = false;
    try { folderPermission = await handle.queryPermission({ mode: 'readwrite' }); }
    catch { folderPermission = 'prompt'; folderUnavailable = true; }
    if (scope !== libraryScope) await loadForm(scope);
  } catch (err) {
    if (err?.name !== 'AbortError') showError(`Could not choose a folder: ${err.message || err}`);
  } finally {
    busy = false;
    busyAction = null;
    render();
  }
});

startBtn.addEventListener('click', async () => {
  if (startBtn.disabled) return;
  void saveDraft();
  busy = true;
  busyAction = 'start';
  clearError();
  render();

  try {
    // The offscreen document cannot request folder permission itself.
    folderPermission = await folderHandle.queryPermission({ mode: 'readwrite' });
    if (folderPermission !== 'granted') {
      folderPermission = await folderHandle.requestPermission({ mode: 'readwrite' });
    }
    if (folderPermission !== 'granted') throw new Error('Folder access was not granted.');

    if ((await libraryContext()).scope !== libraryScope) throw new Error('Library changed. Reopen the popup to check your notes.');
    await deliverHandleToOffscreen(folderHandle);
    const viewportName = (activeTab.width && activeTab.width < 768) ? 'mobile' : 'desktop';
    const response = await chrome.runtime.sendMessage({
      type: 'CAPTURE_START',
      libraryScope,
      kind: selectionKindEl.checked ? 'selection' : 'page',
      selectionTool: rectangleEl.checked ? 'rectangle' : 'element',
      tabId: activeTab.id,
      url: activeTab.url,
      title: activeTab.title || '',
      note: noteEl.value,
      projects: projectEl.value.trim() ? [projectEl.value.trim()] : [],
      tags: tagsEl.value.split(',').map(t => t.trim()).filter(Boolean),
      preferences: {
        liked_aspects: likedAspects.filter((aspect, index) => tasteInputs[index].checked)
      },
      viewportSize: { width: activeTab.width || 0, height: activeTab.height || 0 },
      viewportName,
      mode: manualModeEl.checked ? 'manual' : 'auto'
    });
    if (!response?.ok) throw new Error(response?.error || 'Recording failed to start.');
    window.close();
  } catch (err) {
    showError(`Could not start: ${err.message || err}`);
    busy = false;
    busyAction = null;
    render();
  }
});

document.getElementById('clear-form').addEventListener('click', () => {
  restoreDraft({schema_version:1}); render(); void saveDraft();
});
for (const input of [noteEl, tagsEl, projectEl]) input.addEventListener('input', () => { render(); return saveDraft(); });
for (const input of tasteInputs) input.addEventListener('change', saveDraft);
let pendingHints;
async function fillProjects() {
  const folder = folderHandle;
  if (!folder || folderPermission !== 'granted' || pendingHints === folder) return;
  pendingHints = folder;
  try {
    const projects = await projectNames(folder);
    if (folder === folderHandle) document.getElementById('project-options').replaceChildren(...projects.map(name=>new Option(name,name)));
  } catch { /* Free text works even if the folder is temporarily unreadable. */ }
  finally { if (pendingHints === folder) pendingHints = null; }
}
noteFieldsEl.addEventListener('toggle', () => {
  if (noteFieldsEl.open) void fillProjects();
  return saveDraft();
});
projectEl.addEventListener('focus', fillProjects);
for (const input of [manualModeEl, autoModeEl, selectionKindEl, pageKindEl, rectangleEl, elementsEl]) {
  input.addEventListener('change', () => { render(); void saveDraft(); });
}

stopBtn.addEventListener('click', async () => {
  if (stopBtn.disabled || !capture || !['recording', 'selecting'].includes(capture.phase)) return;
  busy = true;
  busyAction = 'stop';
  clearError();
  render();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'CAPTURE_STOP', tabId: capture.tabId });
    if (!response?.ok) throw new Error(response?.error || 'Could not stop recording.');
    capture = capture.phase === 'selecting' ? null : { ...capture, phase: 'saving' };
  } catch (err) {
    // The page can disappear while this popup is open. Refresh before rendering
    // so an interrupted recording does not leave a dead Stop button behind.
    try {
      const status = await chrome.runtime.sendMessage({ type: 'CAPTURE_STATUS' });
      if (status?.ok) capture = status.capture;
    } catch {}
    showError(`Could not stop: ${err.message || err}`);
  } finally {
    busy = false;
    busyAction = null;
    render();
  }
});

async function deliverHandleToOffscreen(handle) {
  // Ensure offscreen document exists and has subscribed to the channel.
  const ensureRes = await chrome.runtime.sendMessage({ type: 'ENSURE_OFFSCREEN_READY' });
  if (!ensureRes?.ok) throw new Error('Could not prepare saving: ' + (ensureRes?.error || 'unknown error'));

  // BroadcastChannel preserves the handle's methods; runtime messages do not.
  const channel = new BroadcastChannel('design-capture-handles');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      channel.close();
      reject(new Error('Could not connect to the saving process. Try again.'));
    }, 2000);
    channel.onmessage = (e) => {
      if (e.data?.type === 'ACK') {
        clearTimeout(timeout);
        channel.close();
        resolve();
      }
    };
    channel.postMessage({ type: 'HANDLE', handle });
  });
}

function capturePhase(phase) {
  return ({ starting: 'starting', recording: 'recording', stopping: 'stopping', processing: 'processing', saving: 'saving' })[phase] || 'in progress';
}

function isRecordableUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname));
  } catch {
    return false;
  }
}

function safeHost(url) {
  if (!url) return 'Restricted page';
  try { return new URL(url).host || 'Local page'; } catch { return 'Restricted page'; }
}

// Opening from a toolbar click grants activeTab on the current page.
document.getElementById('open-collector')?.addEventListener('click', () => {
  if (!activeTab) return;
  chrome.sidePanel.open({ windowId: activeTab.windowId }).then(() => window.close()).catch(err => showError(err.message));
});
