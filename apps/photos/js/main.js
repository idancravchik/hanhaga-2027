/**
 * Hanhaga 2027 — /photos App
 *
 * - Reads static candidate list from window.CANDIDATES (apps/photos/js/candidates.js).
 * - Tracks photographed candidates in localStorage + non-blocking Drive folder sync via Apps Script.
 * - Captures a photo via live camera (or native mobile file/camera input), previews statically,
 *   and saves "<First Last>.jpg" to Google Drive (overriding any previous photo for the same candidate).
 */

const APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbzHtUR_9Ceec-fLAcrL0ix_6d5v2ejbEbcvqTnPT9rVG6cXb_zJjFUHAClb9fLuo4YguQ/exec";

const STORAGE_KEY = "hanhaga_photos_captured_v1";
const MAX_IMAGE_DIM = 1280;
const JPEG_QUALITY = 0.88;

// DOM Elements
const candidateDropdown = document.getElementById("candidateDropdown");
const comboboxBox = document.getElementById("comboboxBox");
const candidateInput = document.getElementById("candidateInput");
const selectedBadge = document.getElementById("selectedBadge");
const clearCandidateBtn = document.getElementById("clearCandidateBtn");
const toggleDropdownBtn = document.getElementById("toggleDropdownBtn");
const progressCount = document.getElementById("progressCount");
const candidateMenu = document.getElementById("candidateMenu");
const candidateListbox = document.getElementById("candidateListbox");
const candidateEmpty = document.getElementById("candidateEmpty");

const cameraVideo = document.getElementById("cameraVideo");
const photoCanvas = document.getElementById("photoCanvas");
const cameraPlaceholder = document.getElementById("cameraPlaceholder");
const cameraPlaceholderText = document.getElementById("cameraPlaceholderText");
const switchCameraBtn = document.getElementById("switchCameraBtn");
const previewMeta = document.getElementById("previewMeta");
const fileInputFallback = document.getElementById("fileInputFallback");

const statusBox = document.getElementById("statusBox");
const captureBtn = document.getElementById("captureBtn");
const reviewActions = document.getElementById("reviewActions");
const saveBtn = document.getElementById("saveBtn");
const saveBtnIcon = document.getElementById("saveBtnIcon");
const saveBtnSpinner = document.getElementById("saveBtnSpinner");
const saveBtnLabel = document.getElementById("saveBtnLabel");
const retakeBtn = document.getElementById("retakeBtn");

// State
let candidates = [];
let filteredCandidates = [];
let selectedCandidate = "";
let photographedSet = new Set();
let isDropdownOpen = false;
let activeOptionIndex = -1;

let currentStream = null;
let hasLiveStream = false;
let facingMode = "environment";
let hasCapturedPhoto = false;
let capturedDataUrl = null;
let isSaving = false;

/**
 * Loads static candidate list from window.CANDIDATES (trimmed & deduplicated)
 */
function loadStaticCandidates() {
  const raw = Array.isArray(window.CANDIDATES) ? window.CANDIDATES : [];
  const seen = new Set();
  const result = [];

  for (let i = 0; i < raw.length; i++) {
    const name = String(raw[i] || "").trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      result.push(name);
    }
  }

  candidates = result;
  filteredCandidates = result.slice();
}

/**
 * Hydrates photographed candidates from localStorage
 */
function loadLocalPhotographed() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      parsed.forEach((name) => {
        const clean = String(name || "").trim();
        if (clean) photographedSet.add(clean);
      });
    }
  } catch (err) {
    console.warn("Failed to read photographed cache:", err);
  }
}

/**
 * Persists photographed candidates to localStorage
 */
function persistLocalPhotographed() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(photographedSet)));
  } catch (err) {
    console.warn("Failed to write photographed cache:", err);
  }
}

/**
 * Non-blocking sync of already-photographed candidates from Drive folder via Apps Script
 */
async function syncPhotographedFromDrive() {
  try {
    const separator = APPS_SCRIPT_URL.includes("?") ? "&" : "?";
    const res = await fetch(`${APPS_SCRIPT_URL}${separator}action=photographed&_t=${Date.now()}`);
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.success === true && Array.isArray(data.photographed)) {
      let changed = false;
      data.photographed.forEach((name) => {
        const clean = String(name || "").trim();
        if (clean && !photographedSet.has(clean)) {
          photographedSet.add(clean);
          changed = true;
        }
      });
      if (changed) {
        persistLocalPhotographed();
        updateProgressCount();
        updateComboboxDisplay();
        renderDropdownOptions();
        updatePreviewMeta();
      }
    }
  } catch {
    // Non-blocking: silently ignore network errors or legacy endpoint responses
  }
}

/**
 * Displays a status banner message (info | success | error)
 */
function showStatus(message, type = "info") {
  if (!message) {
    statusBox.hidden = true;
    statusBox.textContent = "";
    statusBox.className = "status-box";
    return;
  }
  statusBox.hidden = false;
  statusBox.className = `status-box ${type}`;
  statusBox.textContent = message;
}

/**
 * Updates the "צולמו X מתוך Y" counter
 */
function updateProgressCount() {
  if (candidates.length === 0) {
    progressCount.textContent = "אין מתמיינים ברשימה";
    return;
  }
  let capturedCount = 0;
  candidates.forEach((name) => {
    if (photographedSet.has(name)) {
      capturedCount += 1;
    }
  });
  progressCount.textContent = `צולמו ${capturedCount} מתוך ${candidates.length}`;
}

/**
 * Normalizes Hebrew/English text for flexible search (handles geresh/apostrophes & spacing)
 */
function normalizeSearchText(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/[\u05F3\u05F4'"׳״’‘]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Updates combobox input, disabled state, clear button, and "צולם" badge
 */
function updateComboboxDisplay() {
  const isDisabled = isSaving || candidates.length === 0;
  comboboxBox.dataset.disabled = isDisabled ? "true" : "false";
  candidateInput.disabled = isDisabled;
  toggleDropdownBtn.disabled = isDisabled;
  clearCandidateBtn.disabled = isDisabled;

  candidateInput.placeholder =
    candidates.length > 0 ? "חפש או בחר מתמיין מהרשימה..." : "לא הוגדרו מתמיינים";

  const hasText = Boolean(candidateInput.value && candidateInput.value.trim());
  clearCandidateBtn.hidden = !hasText && !selectedCandidate;

  if (selectedCandidate) {
    candidateInput.classList.add("has-selection");
    selectedBadge.hidden = !photographedSet.has(selectedCandidate);
  } else {
    candidateInput.classList.remove("has-selection");
    selectedBadge.hidden = true;
  }
}

/**
 * Updates preview caption showing target filename and override indicator
 */
function updatePreviewMeta() {
  if (!hasCapturedPhoto) {
    previewMeta.hidden = true;
    previewMeta.textContent = "";
    return;
  }

  if (!selectedCandidate) {
    previewMeta.hidden = false;
    previewMeta.textContent = "בחר מתמיין מהרשימה כדי לשמור את התמונה";
    return;
  }

  const isOverride = photographedSet.has(selectedCandidate);
  previewMeta.hidden = false;
  previewMeta.textContent = isOverride
    ? `יישמר כ-${selectedCandidate}.jpg (יחליף צילום קיים)`
    : `יישמר כ-${selectedCandidate}.jpg`;
}

/**
 * Syncs action buttons visibility & disabled states
 */
function updateActionControls() {
  const hasName = Boolean(selectedCandidate);

  if (hasCapturedPhoto) {
    captureBtn.hidden = true;
    reviewActions.hidden = false;
    saveBtn.disabled = !hasName || isSaving;
    retakeBtn.disabled = isSaving;
  } else {
    captureBtn.hidden = false;
    reviewActions.hidden = true;
    captureBtn.disabled = !hasName || isSaving;
  }

  if (isSaving) {
    saveBtnIcon.hidden = true;
    saveBtnSpinner.hidden = false;
    saveBtnLabel.textContent = "שומר...";
  } else {
    saveBtnIcon.hidden = false;
    saveBtnSpinner.hidden = true;
    saveBtnLabel.textContent = "שמירה";
  }

  updateComboboxDisplay();
}

/**
 * Creates the small checkmark badge element for photographed candidates in listbox
 */
function createPhotographedBadge() {
  const badge = document.createElement("span");
  badge.className = "status-badge";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "badge-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M20 6 9 17l-5-5");
  svg.appendChild(path);

  const label = document.createElement("span");
  label.textContent = "צולם";

  badge.appendChild(svg);
  badge.appendChild(label);
  return badge;
}

/**
 * Renders filtered candidates inside the listbox
 */
function renderDropdownOptions(filterQuery) {
  const effectiveQuery =
    filterQuery !== undefined
      ? filterQuery
      : selectedCandidate && candidateInput.value.trim() === selectedCandidate
        ? ""
        : candidateInput.value;

  const normalizedQuery = normalizeSearchText(effectiveQuery);
  const tokens = normalizedQuery ? normalizedQuery.split(" ").filter(Boolean) : [];

  filteredCandidates =
    tokens.length > 0
      ? candidates.filter((name) => {
          const normalizedName = normalizeSearchText(name);
          return tokens.every((tok) => normalizedName.includes(tok));
        })
      : candidates.slice();

  candidateListbox.innerHTML = "";

  if (filteredCandidates.length === 0) {
    candidateEmpty.hidden = false;
    activeOptionIndex = -1;
    candidateInput.removeAttribute("aria-activedescendant");
    return;
  }

  candidateEmpty.hidden = true;

  if (activeOptionIndex >= filteredCandidates.length) {
    activeOptionIndex = filteredCandidates.length - 1;
  }

  filteredCandidates.forEach((name, idx) => {
    const li = document.createElement("li");
    li.id = `candidate-opt-${idx}`;
    li.className = "dropdown-option";
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", name === selectedCandidate ? "true" : "false");
    if (idx === activeOptionIndex) {
      li.classList.add("active");
    }

    const nameSpan = document.createElement("span");
    nameSpan.className = "option-name";
    nameSpan.textContent = name;
    li.appendChild(nameSpan);

    if (photographedSet.has(name)) {
      li.appendChild(createPhotographedBadge());
    }

    li.addEventListener("mousedown", (e) => {
      // Prevent input blur before click selection
      e.preventDefault();
    });

    li.addEventListener("click", () => {
      selectCandidate(name);
    });

    candidateListbox.appendChild(li);
  });

  if (activeOptionIndex >= 0) {
    candidateInput.setAttribute("aria-activedescendant", `candidate-opt-${activeOptionIndex}`);
  } else {
    candidateInput.removeAttribute("aria-activedescendant");
  }
}

/**
 * Opens the custom dropdown menu
 */
function openDropdown() {
  if (isSaving || candidates.length === 0 || isDropdownOpen) return;
  isDropdownOpen = true;
  candidateMenu.hidden = false;
  comboboxBox.dataset.open = "true";
  candidateInput.setAttribute("aria-expanded", "true");

  const query =
    selectedCandidate && candidateInput.value.trim() === selectedCandidate
      ? ""
      : candidateInput.value;

  renderDropdownOptions(query);

  if (selectedCandidate) {
    const idx = filteredCandidates.indexOf(selectedCandidate);
    activeOptionIndex = idx >= 0 ? idx : 0;
  } else {
    activeOptionIndex = filteredCandidates.length > 0 ? 0 : -1;
  }

  renderDropdownOptions(query);
  window.requestAnimationFrame(() => {
    scrollActiveOptionIntoView();
  });
}

/**
 * Closes the custom dropdown menu
 */
function closeDropdown(restoreFocus = false) {
  if (!isDropdownOpen) return;
  isDropdownOpen = false;
  candidateMenu.hidden = true;
  comboboxBox.dataset.open = "false";
  candidateInput.setAttribute("aria-expanded", "false");
  candidateInput.removeAttribute("aria-activedescendant");
  activeOptionIndex = -1;
  if (restoreFocus) {
    candidateInput.focus();
  }
}

/**
 * Keeps keyboard-highlighted option visible in scroll container
 */
function scrollActiveOptionIntoView() {
  if (activeOptionIndex < 0) return;
  const el = document.getElementById(`candidate-opt-${activeOptionIndex}`);
  if (el) {
    el.scrollIntoView({ block: "nearest" });
  }
}

/**
 * Selects a candidate from the static list
 */
function selectCandidate(name) {
  const prevCandidate = selectedCandidate;
  selectedCandidate = name;
  candidateInput.value = name;
  closeDropdown(false);

  if (prevCandidate && prevCandidate !== name && hasCapturedPhoto) {
    // Discard preview when switching from another candidate so photo isn't saved under wrong name
    resetPreviewToCamera();
  }
  showStatus("", "info");

  updateComboboxDisplay();
  updatePreviewMeta();
  renderDropdownOptions("");
  updateActionControls();
}

/**
 * Starts or restarts live camera video stream
 */
async function startCamera() {
  if (currentStream) {
    currentStream.getTracks().forEach((track) => track.stop());
    currentStream = null;
  }
  hasLiveStream = false;

  if (facingMode === "user") {
    cameraVideo.classList.add("mirrored");
  } else {
    cameraVideo.classList.remove("mirrored");
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraVideo.hidden = true;
    switchCameraBtn.hidden = true;
    cameraPlaceholder.hidden = false;
    cameraPlaceholderText.textContent =
      "הדפדפן לא תומך במצלמה חיה. ניתן לבחור או לצלם תמונה מהמכשיר.";
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280 },
        height: { ideal: 960 }
      },
      audio: false
    });
    currentStream = stream;
    hasLiveStream = true;
    cameraVideo.srcObject = stream;

    if (!hasCapturedPhoto) {
      cameraPlaceholder.hidden = true;
      cameraVideo.hidden = false;
      switchCameraBtn.hidden = false;
    }
  } catch (err) {
    console.warn("Camera access unavailable:", err);
    hasLiveStream = false;
    if (!hasCapturedPhoto) {
      cameraVideo.hidden = true;
      switchCameraBtn.hidden = true;
      cameraPlaceholder.hidden = false;
      cameraPlaceholderText.textContent =
        "לא ניתנה הרשאה למצלמה. לחצו למטה לבחירה או צילום מהמכשיר.";
    }
  }
}

/**
 * Enters static preview state with captured canvas image
 */
function enterPreviewState(dataUrl) {
  capturedDataUrl = dataUrl;
  hasCapturedPhoto = true;

  cameraVideo.hidden = true;
  cameraPlaceholder.hidden = true;
  switchCameraBtn.hidden = true;
  photoCanvas.hidden = false;

  updatePreviewMeta();
  updateActionControls();
}

/**
 * Exits static preview state back to live camera
 */
function resetPreviewToCamera() {
  hasCapturedPhoto = false;
  capturedDataUrl = null;
  photoCanvas.hidden = true;
  previewMeta.hidden = true;
  previewMeta.textContent = "";

  if (hasLiveStream) {
    cameraPlaceholder.hidden = true;
    cameraVideo.hidden = false;
    switchCameraBtn.hidden = false;
  } else {
    cameraVideo.hidden = true;
    switchCameraBtn.hidden = true;
    cameraPlaceholder.hidden = false;
  }

  updateActionControls();
}

/**
 * Captures current video frame (or opens fallback picker if live stream is inactive)
 */
function handleCapture() {
  if (!selectedCandidate || isSaving) return;

  if (!hasLiveStream || !cameraVideo.videoWidth || !cameraVideo.videoHeight) {
    fileInputFallback.click();
    return;
  }

  let width = cameraVideo.videoWidth;
  let height = cameraVideo.videoHeight;

  if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
    if (width > height) {
      height = Math.round((height * MAX_IMAGE_DIM) / width);
      width = MAX_IMAGE_DIM;
    } else {
      width = Math.round((width * MAX_IMAGE_DIM) / height);
      height = MAX_IMAGE_DIM;
    }
  }

  photoCanvas.width = width;
  photoCanvas.height = height;

  const ctx = photoCanvas.getContext("2d");
  ctx.save();
  if (facingMode === "user") {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(cameraVideo, 0, 0, width, height);
  ctx.restore();

  const dataUrl = photoCanvas.toDataURL("image/jpeg", JPEG_QUALITY);
  showStatus("", "info");
  enterPreviewState(dataUrl);
}

/**
 * Handles native file/camera fallback selection
 */
function handleFileFallback(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;

      if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
        if (width > height) {
          height = Math.round((height * MAX_IMAGE_DIM) / width);
          width = MAX_IMAGE_DIM;
        } else {
          width = Math.round((width * MAX_IMAGE_DIM) / height);
          height = MAX_IMAGE_DIM;
        }
      }

      photoCanvas.width = width;
      photoCanvas.height = height;

      const ctx = photoCanvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = photoCanvas.toDataURL("image/jpeg", JPEG_QUALITY);
      enterPreviewState(dataUrl);

      if (!selectedCandidate) {
        showStatus("התמונה נטענה. בחר מתמיין מהרשימה כדי לשמור.", "info");
      } else {
        showStatus("", "info");
      }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  event.target.value = "";
}

/**
 * Uploads static preview photo to Google Drive via Apps Script (overrides existing file with same name)
 */
async function handleSaveToDrive() {
  if (isSaving) return;

  const nameToSave = (selectedCandidate || "").trim();
  if (!nameToSave) {
    showStatus("נא לבחור מתמיין מהרשימה לפני השמירה.", "error");
    return;
  }

  if (!hasCapturedPhoto || !capturedDataUrl) {
    showStatus("נא לצלם תמונה לפני השמירה.", "error");
    return;
  }

  const wasOverride = photographedSet.has(nameToSave);
  isSaving = true;
  closeDropdown(false);
  updateActionControls();
  showStatus(`שומר את "${nameToSave}.jpg" בדרייב...`, "info");

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {
        // text/plain avoids CORS preflight rejection on Google Apps Script endpoints
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        name: nameToSave,
        imageBase64: capturedDataUrl
      })
    });

    if (!response.ok) {
      throw new Error(`שגיאת שרת (${response.status})`);
    }

    const result = await response.json();
    if (!result || !result.success) {
      throw new Error((result && result.error) || "שמירת התמונה נכשלה");
    }

    photographedSet.add(nameToSave);
    persistLocalPhotographed();

    showStatus(
      wasOverride
        ? `התמונה של ${nameToSave} עודכנה בהצלחה`
        : `התמונה של ${nameToSave} נשמרה בהצלחה`,
      "success"
    );

    selectedCandidate = "";
    candidateInput.value = "";
    resetPreviewToCamera();
    updateProgressCount();
    updateComboboxDisplay();
    renderDropdownOptions("");
  } catch (err) {
    console.error("Upload failed:", err);
    showStatus(`שגיאה בשמירה: ${err.message || err}`, "error");
  } finally {
    isSaving = false;
    updateActionControls();
  }
}

/**
 * Handles live typing inside the inline combobox input
 */
function handleInputChange() {
  const typed = candidateInput.value.trim();

  if (selectedCandidate && typed !== selectedCandidate) {
    selectedCandidate = "";
    if (hasCapturedPhoto) {
      resetPreviewToCamera();
    }
    showStatus("", "info");
  }

  activeOptionIndex = 0;

  if (!isDropdownOpen) {
    openDropdown();
  } else {
    renderDropdownOptions(candidateInput.value);
  }

  updateComboboxDisplay();
  updatePreviewMeta();
  updateActionControls();
}

/**
 * Clears input and selected candidate, then opens full dropdown
 */
function handleClearCandidate() {
  candidateInput.value = "";
  if (selectedCandidate) {
    selectedCandidate = "";
    if (hasCapturedPhoto) {
      resetPreviewToCamera();
    }
  }
  showStatus("", "info");
  updateComboboxDisplay();
  updatePreviewMeta();
  updateActionControls();
  if (!isDropdownOpen) {
    openDropdown();
  } else {
    activeOptionIndex = 0;
    renderDropdownOptions("");
  }
  candidateInput.focus();
}

/**
 * Keyboard navigation for inline combobox input
 */
function handleDropdownKeydown(event) {
  if (!isDropdownOpen) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openDropdown();
    }
    return;
  }

  if (event.key === "Escape") {
    event.preventDefault();
    closeDropdown(false);
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (filteredCandidates.length > 0) {
      activeOptionIndex =
        activeOptionIndex < filteredCandidates.length - 1 ? activeOptionIndex + 1 : 0;
      renderDropdownOptions(
        selectedCandidate && candidateInput.value.trim() === selectedCandidate
          ? ""
          : candidateInput.value
      );
      scrollActiveOptionIntoView();
    }
    return;
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();
    if (filteredCandidates.length > 0) {
      activeOptionIndex =
        activeOptionIndex > 0 ? activeOptionIndex - 1 : filteredCandidates.length - 1;
      renderDropdownOptions(
        selectedCandidate && candidateInput.value.trim() === selectedCandidate
          ? ""
          : candidateInput.value
      );
      scrollActiveOptionIntoView();
    }
    return;
  }

  if (event.key === "Enter") {
    if (activeOptionIndex >= 0 && activeOptionIndex < filteredCandidates.length) {
      event.preventDefault();
      selectCandidate(filteredCandidates[activeOptionIndex]);
    } else if (filteredCandidates.length === 1) {
      event.preventDefault();
      selectCandidate(filteredCandidates[0]);
    }
  }
}

// Event Listeners
candidateInput.addEventListener("focus", () => {
  if (!isDropdownOpen) {
    openDropdown();
  }
});

candidateInput.addEventListener("click", () => {
  if (!isDropdownOpen) {
    openDropdown();
  }
});

candidateInput.addEventListener("input", handleInputChange);
candidateInput.addEventListener("keydown", handleDropdownKeydown);

clearCandidateBtn.addEventListener("mousedown", (event) => {
  event.preventDefault();
});
clearCandidateBtn.addEventListener("click", handleClearCandidate);

toggleDropdownBtn.addEventListener("mousedown", (event) => {
  event.preventDefault();
});
toggleDropdownBtn.addEventListener("click", () => {
  if (isDropdownOpen) {
    closeDropdown(false);
  } else {
    openDropdown();
    candidateInput.focus();
  }
});

document.addEventListener("click", (event) => {
  if (isDropdownOpen && !candidateDropdown.contains(event.target)) {
    closeDropdown(false);
  }
});

switchCameraBtn.addEventListener("click", () => {
  facingMode = facingMode === "environment" ? "user" : "environment";
  startCamera();
});

captureBtn.addEventListener("click", handleCapture);
retakeBtn.addEventListener("click", () => {
  resetPreviewToCamera();
  showStatus("", "info");
});
saveBtn.addEventListener("click", handleSaveToDrive);
fileInputFallback.addEventListener("change", handleFileFallback);

// Initialize
document.addEventListener("DOMContentLoaded", () => {
  loadStaticCandidates();
  loadLocalPhotographed();
  updateProgressCount();
  updateComboboxDisplay();
  renderDropdownOptions("");
  updateActionControls();
  startCamera();
  syncPhotographedFromDrive();
});
