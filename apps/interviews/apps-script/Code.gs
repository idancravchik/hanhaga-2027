/**
 * Hanhaga 2027 — /interviews Backend (Google Apps Script)
 *
 * - Connected to Google Spreadsheet "מידע מיונים - מסווג!"
 * - Spreadsheet ID: 1WeyySIVWUOQTnp8feH8htQkbYJBNmRIuaowyKIXiUnE
 * - Sheet / Tab: "ראיונות"
 * - Column A (1): שם
 * - Column B (2): התרשמות מראיון
 * - Column C (3): מראיין
 */

const SPREADSHEET_ID = "1WeyySIVWUOQTnp8feH8htQkbYJBNmRIuaowyKIXiUnE";
const SHEET_NAME = "ראיונות";
const NAME_COL = 1; // A: שם
const IMPRESSION_COL = 2; // B: התרשמות מראיון
const INTERVIEWER_COL = 3; // C: מראיין

/**
 * פונקציית אימות מהיר:
 * הריצו פונקציה זו פעם אחת בעורך Apps Script כדי לאשר גישה לגיליון.
 */
function authorizeSheets() {
  const sheet = getSheet_();
  Logger.log("החיבור הצליח! שם הטאב: " + sheet.getName());
  return "OK";
}

function getSheet_() {
  let ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (e) {}
  if (!ss || ss.getId() !== SPREADSHEET_ID) {
    ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    throw new Error('לא נמצא טאב בשם "' + SHEET_NAME + '" בגיליון');
  }
  return sheet;
}

function ensureHeaders_(sheet) {
  const headerC = String(sheet.getRange(1, INTERVIEWER_COL).getValue() || "").trim();
  if (!headerC) {
    sheet.getRange(1, INTERVIEWER_COL).setValue("מראיין");
  }
}

/**
 * GET:
 * - ?action=get&name=<name> -> fetches latest single candidate impression & interviewer
 * - default (?action=list)   -> lists unique candidates from Column A with B & C values
 */
function doGet(e) {
  try {
    const sheet = getSheet_();
    const action = String((e && e.parameter && e.parameter.action) || "list").trim();
    const lastRow = sheet.getLastRow();

    if (action === "get") {
      const targetName = String((e && e.parameter && e.parameter.name) || "").trim();
      if (!targetName) {
        return jsonResponse({ success: false, error: "חסר שם מתראיין" });
      }
      if (lastRow < 2) {
        return jsonResponse({
          success: true,
          found: false,
          name: targetName,
          impression: "",
          interviewer: "",
          hasImpression: false
        });
      }

      const values = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
      for (let i = 0; i < values.length; i++) {
        const rowName = String(values[i][0] || "").trim();
        if (rowName === targetName) {
          const impression = String(values[i][1] || "");
          const interviewer = String(values[i][2] || "").trim();
          return jsonResponse({
            success: true,
            found: true,
            name: rowName,
            rowIndex: i + 2,
            impression: impression,
            interviewer: interviewer,
            hasImpression: Boolean(impression.trim())
          });
        }
      }

      return jsonResponse({
        success: true,
        found: false,
        name: targetName,
        impression: "",
        interviewer: "",
        hasImpression: false
      });
    }

    // Default: action=list
    if (lastRow < 2) {
      return jsonResponse({ success: true, candidates: [] });
    }

    const values = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
    const seen = {};
    const candidates = [];

    for (let i = 0; i < values.length; i++) {
      const rowName = String(values[i][0] || "").trim();
      if (!rowName || seen[rowName]) continue;
      seen[rowName] = true;

      const impression = String(values[i][1] || "");
      const interviewer = String(values[i][2] || "").trim();
      candidates.push({
        name: rowName,
        impression: impression,
        interviewer: interviewer,
        hasImpression: Boolean(impression.trim())
      });
    }

    return jsonResponse({
      success: true,
      candidates: candidates
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: String(err)
    });
  }
}

/**
 * POST: Saves impression (Column B) and interviewer (Column C) for the matching candidate row in Column A.
 * Uses LockService to prevent concurrent save collisions across interviewers.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ success: false, error: "בקשה ריקה (Missing postData)" });
    }

    const payload = JSON.parse(e.postData.contents);
    const name = String(payload.name || "").trim();
    const impression = String(payload.impression || "");
    const interviewer = String(payload.interviewer || "").trim();

    if (!name) {
      return jsonResponse({ success: false, error: "חסר שם מתראיין" });
    }
    if (!interviewer) {
      return jsonResponse({ success: false, error: "חסר שם מראיין" });
    }
    if (!impression.trim()) {
      return jsonResponse({ success: false, error: "נא לכתוב התרשמות לפני השמירה" });
    }

    const sheet = getSheet_();
    ensureHeaders_(sheet);

    const lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      return jsonResponse({
        success: false,
        error: 'המתראיין לא נמצא בגיליון "' + SHEET_NAME + '"'
      });
    }

    const nameValues = sheet.getRange(2, NAME_COL, lastRow - 1, 1).getValues();
    let rowIndex = -1;
    for (let i = 0; i < nameValues.length; i++) {
      if (String(nameValues[i][0] || "").trim() === name) {
        rowIndex = i + 2;
        break;
      }
    }

    if (rowIndex === -1) {
      return jsonResponse({
        success: false,
        error: 'המתראיין לא נמצא בגיליון "' + SHEET_NAME + '"'
      });
    }

    const existingVal = String(sheet.getRange(rowIndex, IMPRESSION_COL).getValue() || "");
    const overwritten = Boolean(existingVal.trim());

    sheet.getRange(rowIndex, IMPRESSION_COL, 1, 2).setValues([[impression, interviewer]]);

    return jsonResponse({
      success: true,
      name: name,
      rowIndex: rowIndex,
      interviewer: interviewer,
      overwritten: overwritten
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: String(err)
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {}
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
