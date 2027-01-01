/**
 * Hanhaga 2027 — /photos Backend (Google Apps Script)
 *
 * - Google Drive only (no Google Sheets dependency).
 * - Target Drive folder ID: 1E2CRaFYs9-pESk4aPuqtWPijn-zexdFR
 * - doGet(): Lists already-photographed candidates in the Drive folder.
 * - doPost(e): Saves "<First Last>.jpg" to the Drive folder, overriding any previous file with the same name.
 */

const DRIVE_FOLDER_ID = "1E2CRaFYs9-pESk4aPuqtWPijn-zexdFR"; // Folder: "תמונות מתמיינים"

/**
 * פונקציית אימות מהיר:
 * הריצו פונקציה זו פעם אחת בעורך Apps Script כדי לאשר גישה לתיקיית הדרייב.
 */
function authorizeDrive() {
  const folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  Logger.log("החיבור לדרייב הצליח! שם התיקייה: " + folder.getName());
  return "OK";
}

/**
 * GET: Returns list of candidate names that already have a .jpg/.jpeg photo in DRIVE_FOLDER_ID
 */
function doGet() {
  try {
    const folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    const files = folder.getFiles();
    const seen = {};
    const photographed = [];

    while (files.hasNext()) {
      const file = files.next();
      if (file.isTrashed()) continue;

      const fileName = String(file.getName() || "").trim();
      if (!/\.(jpe?g)$/i.test(fileName)) continue;

      const candidateName = fileName.replace(/\.(jpe?g)$/i, "").trim();
      if (candidateName && !seen[candidateName]) {
        seen[candidateName] = true;
        photographed.push(candidateName);
      }
    }

    return jsonResponse({
      success: true,
      photographed: photographed
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: String(err)
    });
  }
}

/**
 * POST: Saves the captured photo to Google Drive folder DRIVE_FOLDER_ID.
 * File name is strictly "<Candidate Name>.jpg". Any existing file with the same name is moved to trash (override).
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ success: false, error: "בקשה ריקה (Missing postData)" });
    }

    const payload = JSON.parse(e.postData.contents);
    const rawName = String(payload.name || payload.candidateName || "").trim();
    const imageBase64 = String(payload.imageBase64 || "");

    if (!rawName || !imageBase64) {
      return jsonResponse({ success: false, error: "חסר שם מתמיין או תמונה" });
    }

    // Sanitize filename characters (/ \ : * ? " < > |) while preserving Hebrew/normal text
    const safeName = rawName.replace(/[\\/:*?"<>|]/g, "-").trim();
    const fileName = safeName + ".jpg";

    const folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);

    // Strip data URL prefix and decode base64 into a JPEG Blob
    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
    const bytes = Utilities.base64Decode(cleanBase64);
    const blob = Utilities.newBlob(bytes, "image/jpeg", fileName);

    // Override: move any existing photo(s) with the exact same name in this folder to trash
    let overwritten = false;
    const existingFiles = folder.getFilesByName(fileName);
    while (existingFiles.hasNext()) {
      existingFiles.next().setTrashed(true);
      overwritten = true;
    }

    const file = folder.createFile(blob);

    return jsonResponse({
      success: true,
      fileName: file.getName(),
      fileId: file.getId(),
      overwritten: overwritten
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: String(err)
    });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
