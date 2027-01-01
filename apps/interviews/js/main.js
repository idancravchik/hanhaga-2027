/**
 * Hanhaga 2027 — /interviews App ("תחנת ראיון")
 *
 * - Reads static interviewer list from window.INTERVIEWERS (apps/interviews/js/interviewers.js).
 * - Loads candidate list & existing impressions dynamically from Google Sheet
 *   "מידע מיונים - מסווג!" tab "ראיונות" via Google Apps Script.
 * - Persists selected interviewer and unsaved drafts locally in localStorage.
 * - Saves impression (Column B) and interviewer name (Column C) back to the sheet.
 */

// יש להדביק כאן את כתובת ה-Web App של Google Apps Script לאחר פריסת apps/interviews/apps-script/Code.gs:
const APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbwexIGl14O62HdJaJaaHbE3XH0-qgpiUTPm6HY86K3J6umOsIxseJrf9rVD7hAUkBcdJA/exec";

const INTERVIEWER_KEY = "hanhaga_interviews_interviewer_v1";
const CACHE_KEY = "hanhaga_interviews_cache_v1";
const DRAFTS_KEY = "hanhaga_interviews_drafts_v1";

// DOM Elements
const interviewerSelect = document.getElementById("interviewerSelect");
const refreshListBtn = document.getElementById("refreshListBtn");
const progressCount = document.getElementById("progressCount");

const candidateDropdown = document.getElementById("candidateDropdown");
const comboboxBox = document.getElementById("comboboxBox");
const candidateInput = document.getElementById("candidateInput");
const selectedBadge = document.getElementById("selectedBadge");
const clearCandidateBtn = document.getElementById("clearCandidateBtn");
const toggleDropdownBtn = document.getElementById("toggleDropdownBtn");
const candidateMenu = document.getElementById("candidateMenu");
const candidateListbox = document.getElementById("candidateListbox");
const candidateEmpty = document.getElementById("candidateEmpty");

const impressionSection = document.getElementById("impressionSection");
const charCount = document.getElementById("charCount");
const existingMeta = document.getElementById("existingMeta");
const draftBanner = document.getElementById("draftBanner");
const restoreFromSheetBtn = document.getElementById("restoreFromSheetBtn");
const impressionInput = document.getElementById("impressionInput");

const statusBox = document.getElementById("statusBox");
const actionsRow = document.getElementById("actionsRow");
const saveBtn = document.getElementById("saveBtn");
const saveBtnIcon = document.getElementById("saveBtnIcon");
const saveBtnSpinner = document.getElementById("saveBtnSpinner");
const saveBtnLabel = document.getElementById("saveBtnLabel");
const discardBtn = document.getElementById("discardBtn");

const unsavedModal = document.getElementById("unsavedModal");
const unsavedModalClose = document.getElementById("unsavedModalClose");
const unsavedModalMessage = document.getElementById("unsavedModalMessage");
const unsavedLeaveBtn = document.getElementById("unsavedLeaveBtn");
const unsavedStayBtn = document.getElementById("unsavedStayBtn");

// State
let candidates = [];
let candidatesMap = new Map();
let filteredCandidates = [];
let selectedCandidate = "";
let selectedInterviewer = "";
let isDropdownOpen = false;
let activeOptionIndex = -1;

let serverImpression = "";
let serverInterviewer = "";
let hasTypedSinceSelect = false;
let activeGetToken = 0;

let isLoadingList = false;
let isSaving = false;
let pendingUnsavedAction = null;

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
 * LocalStorage helpers for drafts
 */
function readDraftsMap() {
  try {
    const raw = window.localStorage.getItem(DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getDraft(name) {
  if (!name) return null;
  const drafts = readDraftsMap();
  return Object.prototype.hasOwnProperty.call(drafts, name) ? String(drafts[name]) : null;
}

function setDraft(name, text) {
  if (!name) return;
  try {
    const drafts = readDraftsMap();
    drafts[name] = text;
    window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  } catch (err) {
    console.warn("Failed to persist draft:", err);
  }
}

function removeDraft(name) {
  if (!name) return;
  try {
    const drafts = readDraftsMap();
    if (Object.prototype.hasOwnProperty.call(drafts, name)) {
      delete drafts[name];
      window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    }
  } catch (err) {
    console.warn("Failed to remove draft:", err);
  }
}

/**
 * LocalStorage helpers for candidate list cache
 */
function saveCandidatesCache() {
  try {
    const list = candidates.map((name) => candidatesMap.get(name)).filter(Boolean);
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({ candidates: list }));
  } catch (err) {
    console.warn("Failed to write candidates cache:", err);
  }
}

function applyCandidatesList(rawList) {
  const seen = new Set();
  const nextCandidates = [];
  const nextMap = new Map();

  (Array.isArray(rawList) ? rawList : []).forEach((item) => {
    if (!item || typeof item !== "object") return;
    const name = String(item.name || "").trim();
    if (!name || seen.has(name)) return;
    seen.add(name);

    const impression = String(item.impression || "");
    const interviewer = String(item.interviewer || "").trim();
    const hasImpression = Boolean(item.hasImpression || impression.trim());

    nextCandidates.push(name);
    nextMap.set(name, { name, impression, interviewer, hasImpression });
  });

  candidates = nextCandidates;
  candidatesMap = nextMap;
}

function loadCandidatesCache() {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.candidates)) {
      applyCandidatesList(parsed.candidates);
    }
  } catch (err) {
    console.warn("Failed to read candidates cache:", err);
  }
}

/**
 * Populates the static interviewer select and restores saved interviewer from localStorage
 */
function initInterviewerSelect() {
  const rawList = Array.isArray(window.INTERVIEWERS) ? window.INTERVIEWERS : [];
  const uniqueList = [];
  const seen = new Set();

  rawList.forEach((name) => {
    const clean = String(name || "").trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      uniqueList.push(clean);
    }
  });

  interviewerSelect.innerHTML = "";
  const defaultOpt = document.createElement("option");
  defaultOpt.value = "";
  defaultOpt.textContent = "בחר מראיין/ת...";
  interviewerSelect.appendChild(defaultOpt);

  uniqueList.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    interviewerSelect.appendChild(opt);
  });

  try {
    const saved = String(window.localStorage.getItem(INTERVIEWER_KEY) || "").trim();
    if (saved && seen.has(saved)) {
      selectedInterviewer = saved;
      interviewerSelect.value = saved;
    }
  } catch (err) {
    console.warn("Failed to restore interviewer selection:", err);
  }
}

/**
 * Updates progress counter ("רואיינו X מתוך Y")
 */
function updateProgressCount() {
  if (candidates.length === 0) {
    progressCount.textContent = isLoadingList ? "טוען..." : "אין מתראיינים";
    return;
  }

  let doneCount = 0;
  candidates.forEach((name) => {
    const entry = candidatesMap.get(name);
    if (entry && entry.hasImpression) {
      doneCount += 1;
    }
  });
  progressCount.textContent = `רואיינו ${doneCount} מתוך ${candidates.length}`;
}

/**
 * Checks whether current candidate textarea has unsaved changes relative to sheet
 */
function isDirty() {
  return Boolean(selectedCandidate && impressionInput.value !== serverImpression);
}

/**
 * Updates character counter above textarea
 */
function updateCharCount() {
  const len = impressionInput.value.length;
  charCount.textContent = len > 0 ? `${len} תווים` : "";
}

/**
 * Updates metadata strip above textarea
 */
function updateExistingMeta(isFetching = false) {
  if (!selectedCandidate) {
    existingMeta.hidden = true;
    existingMeta.textContent = "";
    return;
  }

  if (isFetching && !serverImpression.trim()) {
    existingMeta.hidden = false;
    existingMeta.textContent = "טוען התרשמות עדכנית מהגיליון...";
    return;
  }

  if (serverImpression.trim()) {
    existingMeta.hidden = false;
    existingMeta.textContent = serverInterviewer
      ? `נשמר בעבר ע״י ${serverInterviewer}`
      : "קיימת התרשמות שמורה בגיליון";
    return;
  }

  existingMeta.hidden = true;
  existingMeta.textContent = "";
}

/**
 * Updates combobox input, disabled state, clear button, and "רואיין" badge
 */
function updateComboboxDisplay() {
  const isDisabled = isSaving || candidates.length === 0;
  comboboxBox.dataset.disabled = isDisabled ? "true" : "false";
  candidateInput.disabled = isDisabled;
  toggleDropdownBtn.disabled = isDisabled;
  clearCandidateBtn.disabled = isDisabled;

  if (candidates.length === 0) {
    candidateInput.placeholder = isLoadingList ? "טוען רשימת מתראיינים..." : "לא נמצאו מתראיינים";
  } else {
    candidateInput.placeholder = "חפש או בחר מתמיין/מתראיין מהרשימה...";
  }

  const hasText = Boolean(candidateInput.value && candidateInput.value.trim());
  clearCandidateBtn.hidden = !hasText && !selectedCandidate;

  const entry = selectedCandidate ? candidatesMap.get(selectedCandidate) : null;
  if (selectedCandidate) {
    candidateInput.classList.add("has-selection");
    selectedBadge.hidden = !(entry && entry.hasImpression);
  } else {
    candidateInput.classList.remove("has-selection");
    selectedBadge.hidden = true;
  }
}

/**
 * Syncs action buttons, editor visibility, and loading states
 */
function updateActionControls() {
  const hasCandidate = Boolean(selectedCandidate);
  impressionSection.hidden = !hasCandidate;
  actionsRow.hidden = !hasCandidate;

  interviewerSelect.disabled = isSaving;
  refreshListBtn.disabled = isSaving || isLoadingList || !APPS_SCRIPT_URL;
  impressionInput.disabled = isSaving;
  restoreFromSheetBtn.disabled = isSaving;

  const hasText = Boolean(impressionInput.value.trim());
  const hasInterviewer = Boolean(selectedInterviewer);
  saveBtn.disabled = isSaving || !hasCandidate || !hasInterviewer || !hasText;
  discardBtn.hidden = !isDirty();
  discardBtn.disabled = isSaving;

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
 * Creates the small checkmark badge element for interviewed candidates in listbox
 */
function createInterviewedBadge() {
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
  label.textContent = "רואיין";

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

    const entry = candidatesMap.get(name);
    if (entry && entry.hasImpression) {
      li.appendChild(createInterviewedBadge());
    }

    li.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });

    li.addEventListener("click", () => {
      requestCandidateSwitch(name);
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

function scrollActiveOptionIntoView() {
  if (activeOptionIndex < 0) return;
  const el = document.getElementById(`candidate-opt-${activeOptionIndex}`);
  if (el) {
    el.scrollIntoView({ block: "nearest" });
  }
}

/**
 * Unsaved changes modal handling
 */
function openUnsavedModal(actionCallback) {
  pendingUnsavedAction = actionCallback;
  unsavedModalMessage.textContent = `יש שינויים שלא נשמרו עבור ${selectedCandidate}. לעבור בלי לשמור?`;
  unsavedModal.hidden = false;
  unsavedStayBtn.focus();
}

function closeUnsavedModal() {
  unsavedModal.hidden = true;
  pendingUnsavedAction = null;
}

/**
 * Applies candidate selection and fetches latest row from Google Sheets
 */
async function applyCandidateSelection(name) {
  selectedCandidate = name;
  candidateInput.value = name;
  hasTypedSinceSelect = false;
  closeDropdown(false);
  showStatus("", "info");

  const cached = candidatesMap.get(name) || {
    name,
    impression: "",
    interviewer: "",
    hasImpression: false
  };

  serverImpression = cached.impression;
  serverInterviewer = cached.interviewer;

  const localDraft = getDraft(name);
  if (localDraft !== null && localDraft !== serverImpression) {
    impressionInput.value = localDraft;
    draftBanner.hidden = false;
  } else {
    impressionInput.value = serverImpression;
    draftBanner.hidden = true;
  }

  updateCharCount();
  updateExistingMeta(Boolean(APPS_SCRIPT_URL));
  renderDropdownOptions("");
  updateActionControls();

  if (!APPS_SCRIPT_URL) return;

  const reqToken = ++activeGetToken;
  try {
    const separator = APPS_SCRIPT_URL.includes("?") ? "&" : "?";
    const res = await fetch(
      `${APPS_SCRIPT_URL}${separator}action=get&name=${encodeURIComponent(name)}&_t=${Date.now()}`
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !data.success) {
      throw new Error((data && data.error) || "שליפת הנתונים נכשלה");
    }

    if (reqToken !== activeGetToken || selectedCandidate !== name) return;

    const freshImpression = String(data.impression || "");
    const freshInterviewer = String(data.interviewer || "").trim();
    const freshHasImpression = Boolean(data.hasImpression || freshImpression.trim());

    candidatesMap.set(name, {
      name,
      impression: freshImpression,
      interviewer: freshInterviewer,
      hasImpression: freshHasImpression
    });
    saveCandidatesCache();

    serverImpression = freshImpression;
    serverInterviewer = freshInterviewer;

    const latestDraft = getDraft(name);
    if (!hasTypedSinceSelect && (latestDraft === null || latestDraft === freshImpression)) {
      impressionInput.value = freshImpression;
      draftBanner.hidden = true;
      if (latestDraft === freshImpression) {
        removeDraft(name);
      }
    } else if (latestDraft !== null && latestDraft !== freshImpression) {
      draftBanner.hidden = false;
    }

    updateCharCount();
    updateExistingMeta(false);
    updateProgressCount();
    renderDropdownOptions("");
    updateActionControls();
  } catch (err) {
    if (reqToken !== activeGetToken || selectedCandidate !== name) return;
    console.warn("Failed to fetch fresh candidate impression:", err);
    updateExistingMeta(false);
  }
}

/**
 * Clears selected candidate & hides editor
 */
function clearCandidateSelection(keepTypedText = "") {
  activeGetToken += 1;
  selectedCandidate = "";
  serverImpression = "";
  serverInterviewer = "";
  hasTypedSinceSelect = false;
  impressionInput.value = "";
  draftBanner.hidden = true;
  candidateInput.value = keepTypedText;
  updateCharCount();
  updateExistingMeta(false);
  updateActionControls();
}

/**
 * Guards candidate switches against losing unsaved changes
 */
function requestCandidateSwitch(nextName) {
  if (nextName === selectedCandidate) {
    closeDropdown(false);
    return;
  }

  if (isDirty()) {
    closeDropdown(false);
    openUnsavedModal(() => {
      void applyCandidateSelection(nextName);
    });
    return;
  }

  void applyCandidateSelection(nextName);
}

/**
 * Loads full candidate list & current statuses from Google Sheet via Apps Script
 */
async function loadCandidatesFromSheet() {
  if (!APPS_SCRIPT_URL) {
    updateProgressCount();
    updateActionControls();
    showStatus("יש להגדיר את כתובת ה-Apps Script בקובץ main.js לאחר פריסת Code.gs", "info");
    return;
  }

  isLoadingList = true;
  updateProgressCount();
  updateActionControls();

  try {
    const separator = APPS_SCRIPT_URL.includes("?") ? "&" : "?";
    const res = await fetch(`${APPS_SCRIPT_URL}${separator}action=list&_t=${Date.now()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !data.success || !Array.isArray(data.candidates)) {
      throw new Error((data && data.error) || "טעינת רשימת המתראיינים נכשלה");
    }

    applyCandidatesList(data.candidates);
    saveCandidatesCache();
    showStatus("", "info");

    if (selectedCandidate && !candidatesMap.has(selectedCandidate)) {
      clearCandidateSelection("");
    }
  } catch (err) {
    console.error("Failed to load candidates:", err);
    showStatus(`שגיאה בטעינת רשימה מהגיליון: ${err.message || err}`, "error");
  } finally {
    isLoadingList = false;
    updateProgressCount();
    renderDropdownOptions();
    updateActionControls();
  }
}

/**
 * Handles live typing inside the inline combobox input
 */
function handleCandidateInputChange() {
  const rawValue = candidateInput.value;
  const trimmed = rawValue.trim();

  if (selectedCandidate && trimmed !== selectedCandidate) {
    if (isDirty()) {
      candidateInput.value = selectedCandidate;
      closeDropdown(false);
      openUnsavedModal(() => {
        clearCandidateSelection(rawValue);
        activeOptionIndex = 0;
        openDropdown();
        renderDropdownOptions(rawValue);
        candidateInput.focus();
      });
      return;
    }

    clearCandidateSelection(rawValue);
    showStatus("", "info");
  }

  activeOptionIndex = 0;
  if (!isDropdownOpen) {
    openDropdown();
  } else {
    renderDropdownOptions(rawValue);
  }
  updateComboboxDisplay();
}

/**
 * Clears input and selected candidate, then opens full dropdown
 */
function handleClearCandidateClick() {
  if (isDirty()) {
    closeDropdown(false);
    openUnsavedModal(() => {
      clearCandidateSelection("");
      showStatus("", "info");
      activeOptionIndex = 0;
      openDropdown();
      candidateInput.focus();
    });
    return;
  }

  clearCandidateSelection("");
  showStatus("", "info");
  if (!isDropdownOpen) {
    openDropdown();
  } else {
    activeOptionIndex = 0;
    renderDropdownOptions("");
  }
  candidateInput.focus();
}

/**
 * Restores textarea content to the last saved value from Google Sheets
 */
function handleDiscardChanges() {
  if (!selectedCandidate || isSaving) return;
  impressionInput.value = serverImpression;
  removeDraft(selectedCandidate);
  draftBanner.hidden = true;
  hasTypedSinceSelect = false;
  updateCharCount();
  updateActionControls();
  impressionInput.focus();
}

/**
 * Saves impression (Column B) and interviewer (Column C) to Google Sheet
 */
async function handleSave() {
  if (isSaving) return;

  if (!APPS_SCRIPT_URL) {
    showStatus("חסרה כתובת Apps Script בקובץ main.js.", "error");
    return;
  }

  const nameToSave = (selectedCandidate || "").trim();
  const interviewerToSave = (selectedInterviewer || "").trim();
  const impressionText = impressionInput.value;

  if (!interviewerToSave) {
    showStatus("נא לבחור את שם המראיין/ת לפני השמירה.", "error");
    interviewerSelect.focus();
    return;
  }
  if (!nameToSave) {
    showStatus("נא לבחור מתראיין מהרשימה לפני השמירה.", "error");
    candidateInput.focus();
    return;
  }
  if (!impressionText.trim()) {
    showStatus("נא לכתוב התרשמות לפני השמירה.", "error");
    impressionInput.focus();
    return;
  }

  isSaving = true;
  closeDropdown(false);
  updateActionControls();
  showStatus(`שומר את ההתרשמות עבור "${nameToSave}"...`, "info");

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {
        // text/plain avoids CORS preflight rejection on Google Apps Script endpoints
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        name: nameToSave,
        impression: impressionText,
        interviewer: interviewerToSave
      })
    });

    if (!response.ok) {
      throw new Error(`שגיאת שרת (${response.status})`);
    }

    const result = await response.json();
    if (!result || !result.success) {
      throw new Error((result && result.error) || "שמירת ההתרשמות נכשלה");
    }

    candidatesMap.set(nameToSave, {
      name: nameToSave,
      impression: impressionText,
      interviewer: interviewerToSave,
      hasImpression: true
    });
    saveCandidatesCache();
    removeDraft(nameToSave);

    showStatus(
      result.overwritten
        ? `ההתרשמות עבור ${nameToSave} עודכנה בהצלחה`
        : `ההתרשמות עבור ${nameToSave} נשמרה בהצלחה`,
      "success"
    );

    // Reset candidate selection & editor while keeping interviewer selected
    clearCandidateSelection("");
    updateProgressCount();
    renderDropdownOptions("");
  } catch (err) {
    console.error("Save failed:", err);
    showStatus(`שגיאה בשמירה: ${err.message || err}`, "error");
  } finally {
    isSaving = false;
    updateActionControls();
  }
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
      requestCandidateSwitch(filteredCandidates[activeOptionIndex]);
    } else if (filteredCandidates.length === 1) {
      event.preventDefault();
      requestCandidateSwitch(filteredCandidates[0]);
    }
  }
}

// Event Listeners
interviewerSelect.addEventListener("change", () => {
  selectedInterviewer = (interviewerSelect.value || "").trim();
  try {
    window.localStorage.setItem(INTERVIEWER_KEY, selectedInterviewer);
  } catch (err) {
    console.warn("Failed to persist interviewer selection:", err);
  }
  updateActionControls();
});

refreshListBtn.addEventListener("click", () => {
  void loadCandidatesFromSheet();
});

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

candidateInput.addEventListener("input", handleCandidateInputChange);
candidateInput.addEventListener("keydown", handleDropdownKeydown);

clearCandidateBtn.addEventListener("mousedown", (event) => {
  event.preventDefault();
});
clearCandidateBtn.addEventListener("click", handleClearCandidateClick);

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

impressionInput.addEventListener("input", () => {
  if (!selectedCandidate) return;
  hasTypedSinceSelect = true;
  const val = impressionInput.value;

  if (val === serverImpression) {
    removeDraft(selectedCandidate);
    draftBanner.hidden = true;
  } else {
    setDraft(selectedCandidate, val);
  }

  updateCharCount();
  updateActionControls();
});

restoreFromSheetBtn.addEventListener("click", handleDiscardChanges);
discardBtn.addEventListener("click", handleDiscardChanges);
saveBtn.addEventListener("click", () => {
  void handleSave();
});

// Modal listeners
unsavedModalClose.addEventListener("click", closeUnsavedModal);
unsavedStayBtn.addEventListener("click", closeUnsavedModal);
unsavedLeaveBtn.addEventListener("click", () => {
  const action = pendingUnsavedAction;
  closeUnsavedModal();
  if (typeof action === "function") {
    action();
  }
});
unsavedModal.addEventListener("click", (event) => {
  if (event.target === unsavedModal) {
    closeUnsavedModal();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !unsavedModal.hidden) {
    closeUnsavedModal();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (isDirty() && !isSaving) {
    event.preventDefault();
    event.returnValue = "";
  }
});

// Initialize
document.addEventListener("DOMContentLoaded", () => {
  initInterviewerSelect();
  loadCandidatesCache();
  updateProgressCount();
  updateComboboxDisplay();
  renderDropdownOptions("");
  updateActionControls();
  void loadCandidatesFromSheet();
});
