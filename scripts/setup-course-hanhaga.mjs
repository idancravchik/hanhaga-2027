#!/usr/bin/env node
/**
 * scripts/setup-course-hanhaga.mjs
 *
 * One-shot / idempotent infrastructure migration script for `course-hanhaga`:
 * 1. Optionally deletes legacy test docs from root `/users` when `--delete-ids=...` is provided.
 * 2. Imports `backups/packages/hanhaga-2026.hanhaga.json` -> `/courses/hanhaga-2026/...`
 * 3. Imports `backups/packages/hashlama-2026.hanhaga.json` -> `/courses/hashlama-2026/...`
 * 4. Seeds `/templates/metadata`, `/templates/exam_templates`, and `/templates/event_templates`.
 * 5. Verifies imported document counts per collection and course metadata in `course-hanhaga`.
 *
 * Zero external dependencies — uses Firebase CLI OAuth token from
 * `~/.config/configstore/firebase-tools.json` and Firestore REST API v1.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const TARGET_PROJECT = 'course-hanhaga';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${TARGET_PROJECT}/databases/(default)/documents`;
const DOC_PREFIX = `projects/${TARGET_PROJECT}/databases/(default)/documents`;

const DATA_COLLECTIONS = [
  'users',
  'exams',
  'grades',
  'attendance',
  'events',
  'notes',
  'bulletin_boards'
];

const DEFAULT_TAG_CATALOG = [
  { id: 'religion_jewish', label: 'דתי יהודי', color: 'purple', requiresDetail: false },
  { id: 'religion_arab', label: 'דתי ערבי', color: 'purple', requiresDetail: false },
  { id: 'vegan', label: 'טבעוני', color: 'green', requiresDetail: false },
  { id: 'vegetarian', label: 'צמחוני', color: 'green', requiresDetail: false },
  { id: 'sensitivity', label: 'רגישות', color: 'red', requiresDetail: true },
  { id: 'allergy', label: 'אלרגיה', color: 'red', requiresDetail: true },
  { id: 'special_ed', label: 'חנ"מ', color: 'blue', requiresDetail: false },
  { id: 'school_sole', label: 'בודד מבית ספר', color: 'blue', requiresDetail: false },
  { id: 'epilepsy', label: 'אפילפסיה', color: 'red', requiresDetail: false },
  { id: 'asthma', label: 'אסטמה', color: 'red', requiresDetail: false },
  { id: 'diabetes', label: 'סוכרת', color: 'red', requiresDetail: false },
  { id: 'medical_extra', label: 'מצב רפואי חריג', color: 'red', requiresDetail: true }
];

function getFirebaseAccessToken() {
  const configPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(`Firebase CLI config not found at ${configPath}. Run "npx firebase login" first.`);
  }

  let config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const expiresAt = Number(config?.tokens?.expires_at || 0);

  if (!config?.tokens?.access_token || Date.now() >= expiresAt - 60_000) {
    console.log('🔄 Firebase access token missing or expired — refreshing via Firebase CLI...');
    try {
      execFileSync('firebase', ['projects:list'], {
        stdio: 'ignore',
        shell: process.platform === 'win32'
      });
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      throw new Error(`Failed to refresh Firebase CLI token: ${err.message}. Run "npx firebase login".`);
    }
  }

  const token = config?.tokens?.access_token;
  if (!token) {
    throw new Error('No access_token found in firebase-tools.json. Run "npx firebase login".');
  }
  return token;
}

function toFirestoreValue(value) {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { nullValue: null };
    }
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => toFirestoreValue(item))
      }
    };
  }
  if (typeof value === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      fields[k] = toFirestoreValue(v);
    }
    return {
      mapValue: { fields }
    };
  }
  return { stringValue: String(value) };
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return val;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return parseFloat(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return val;
}

function fromFirestoreDoc(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc?.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

async function commitWrites(token, writes) {
  const BATCH_SIZE = 250;
  for (let i = 0; i < writes.length; i += BATCH_SIZE) {
    const chunk = writes.slice(i, i + BATCH_SIZE);
    const res = await fetch(`${FIRESTORE_BASE}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ writes: chunk })
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Firestore commit failed (${res.status}): ${txt}`);
    }
  }
}

async function fetchDoc(token, relativePath) {
  const encodedPath = relativePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const res = await fetch(`${FIRESTORE_BASE}/${encodedPath}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Failed to fetch doc ${relativePath} (${res.status}): ${txt}`);
  }
  return res.json();
}

async function countCollectionDocs(token, collectionPath) {
  const encodedPath = collectionPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  let total = 0;
  let pageToken = '';
  do {
    const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `${FIRESTORE_BASE}/${encodedPath}?pageSize=1000&mask.fieldPaths=__name__${pageParam}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 404) return 0;
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Failed to list ${collectionPath} (${res.status}): ${txt}`);
    }
    const data = await res.json();
    if (Array.isArray(data.documents)) {
      total += data.documents.length;
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return total;
}

function getDeleteIdsArg() {
  const raw = process.argv.find((arg) => arg.startsWith('--delete-ids='));
  if (!raw) return [];
  return raw
    .slice('--delete-ids='.length)
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

async function deleteLegacyTestUsers(token) {
  const legacyIds = getDeleteIdsArg();
  if (legacyIds.length === 0) {
    console.log('\n🧹 Step 1: No --delete-ids provided; skipping root /users cleanup.');
    return;
  }
  console.log('\n🧹 Step 1: Removing specified legacy docs from root /users...');
  const writes = [];
  for (const id of legacyIds) {
    const existing = await fetchDoc(token, `users/${id}`);
    console.log(`   - users/${id}: ${existing ? 'found -> queuing delete' : 'already absent'}`);
    writes.push({ delete: `${DOC_PREFIX}/users/${id}` });
  }
  await commitWrites(token, writes);
  console.log('   ✅ Specified legacy docs cleanup committed.');
}

function loadPackage(fileName) {
  const fullPath = path.join(rootDir, 'backups', 'packages', fileName);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Backup package not found: ${fullPath}`);
  }
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function cleanDocPayload(rawDoc, docId) {
  const { _docId, _createTime, _updateTime, ...rest } = rawDoc || {};
  return {
    id: docId,
    ...rest
  };
}

async function importCoursePackage(token, pkg, targetMeta) {
  const { slug, name, logoUrl, status } = targetMeta;
  const nowIso = new Date().toISOString();
  console.log(`\n📦 Importing "${name}" -> /courses/${slug} (status: ${status})...`);

  const writes = [];

  // 1. Course metadata document
  const courseMetaDoc = {
    id: slug,
    slug,
    name,
    logoUrl,
    status,
    createdAt: pkg?.course?.createdAt || nowIso,
    updatedAt: nowIso
  };
  writes.push({
    update: {
      name: `${DOC_PREFIX}/courses/${slug}`,
      fields: toFirestoreFields(courseMetaDoc)
    }
  });

  // 2. Course config/settings document
  const {
    _docId: _cfgDocId,
    _createTime: _cfgCt,
    _updateTime: _cfgUt,
    id: _cfgId,
    staffLoginMethod: _legacyStaffLoginMethod,
    isOtpDisabled: _legacyIsOtpDisabled,
    ...rawConfig
  } = pkg?.config || {};
  const settingsDoc = {
    id: 'settings',
    isSiteClosed: Boolean(rawConfig.isSiteClosed),
    ...rawConfig,
    tagCatalog: Array.isArray(rawConfig.tagCatalog) && rawConfig.tagCatalog.length > 0
      ? rawConfig.tagCatalog
      : DEFAULT_TAG_CATALOG
  };
  writes.push({
    update: {
      name: `${DOC_PREFIX}/courses/${slug}/config/settings`,
      fields: toFirestoreFields(settingsDoc)
    }
  });

  // 3. Subcollections preserving exact _docId
  const expectedCounts = {};
  for (const colName of DATA_COLLECTIONS) {
    const docs = Array.isArray(pkg?.data?.[colName]) ? pkg.data[colName] : [];
    expectedCounts[colName] = docs.length;
    for (const rawDoc of docs) {
      const docId = String(rawDoc._docId || rawDoc.id || '').trim();
      if (!docId) {
        throw new Error(`Missing _docId/id in ${slug}/${colName}: ${JSON.stringify(rawDoc)}`);
      }
      const cleanData = cleanDocPayload(rawDoc, docId);
      writes.push({
        update: {
          name: `${DOC_PREFIX}/courses/${slug}/${colName}/${docId}`,
          fields: toFirestoreFields(cleanData)
        }
      });
    }
    console.log(`   - Prepared ${colName.padEnd(16)}: ${docs.length} docs`);
  }

  await commitWrites(token, writes);
  console.log(`   ✅ Committed ${writes.length} total writes for /courses/${slug}.`);
  return expectedCounts;
}

async function seedTemplates(token, hanhagaPkg) {
  console.log('\n🧩 Step 4: Seeding /templates (Approach D blueprints)...');
  const nowIso = new Date().toISOString();

  const metadataDoc = {
    tagCatalog: DEFAULT_TAG_CATALOG,
    defaultLogoUrl: '/logo.png',
    updatedAt: nowIso
  };

  const rawExams = Array.isArray(hanhagaPkg?.data?.exams) ? hanhagaPkg.data.exams : [];
  const examTemplates = rawExams.map((exam, index) => ({
    id: String(exam._docId || exam.id || `exam_tpl_${index + 1}`),
    title: String(exam.title || ''),
    categories: Array.isArray(exam.categories)
      ? exam.categories.map((cat) => {
          const maxNum = Number(cat.maxScore ?? cat.max ?? 0);
          return {
            name: String(cat.name || ''),
            maxScore: Number.isFinite(maxNum) ? maxNum : 0,
            max: Number.isFinite(maxNum) ? maxNum : 0
          };
        })
      : [],
    showVerbalOnly: Boolean(exam.showVerbalOnly),
    isStudentVisible: false,
    isVisible: true,
    isAssistantVisible: Boolean(exam.isAssistantVisible),
    order: index
  }));

  const rawEvents = Array.isArray(hanhagaPkg?.data?.events) ? hanhagaPkg.data.events : [];
  const eventTemplates = rawEvents.map((ev, index) => ({
    id: String(ev._docId || ev.id || `event_tpl_${index + 1}`),
    title: String(ev.title || ''),
    type: String(ev.type || 'מפגש'),
    location: String(ev.location || ''),
    description: String(ev.description || ''),
    order: index
  }));

  const writes = [
    {
      update: {
        name: `${DOC_PREFIX}/templates/metadata`,
        fields: toFirestoreFields(metadataDoc)
      }
    },
    {
      update: {
        name: `${DOC_PREFIX}/templates/exam_templates`,
        fields: toFirestoreFields({ items: examTemplates, updatedAt: nowIso })
      }
    },
    {
      update: {
        name: `${DOC_PREFIX}/templates/event_templates`,
        fields: toFirestoreFields({ items: eventTemplates, updatedAt: nowIso })
      }
    }
  ];

  await commitWrites(token, writes);
  console.log(`   ✅ Seeded /templates/metadata (${DEFAULT_TAG_CATALOG.length} tags)`);
  console.log(`   ✅ Seeded /templates/exam_templates (${examTemplates.length} templates)`);
  console.log(`   ✅ Seeded /templates/event_templates (${eventTemplates.length} templates)`);

  return {
    tagsCount: DEFAULT_TAG_CATALOG.length,
    examTemplatesCount: examTemplates.length,
    eventTemplatesCount: eventTemplates.length
  };
}

async function verifyMigration(token, coursesToVerify) {
  console.log('\n🔍 Step 5: Verifying migration in Firestore (`course-hanhaga`)...');

  // Verify any specified legacy docs are gone
  const legacyIds = getDeleteIdsArg();
  for (const id of legacyIds) {
    const doc = await fetchDoc(token, `users/${id}`);
    if (doc) {
      throw new Error(`Verification failed: legacy doc users/${id} still exists!`);
    }
  }
  if (legacyIds.length > 0) {
    console.log(`   ✅ Specified legacy docs (${legacyIds.join(', ')}) confirmed deleted.`);
  }

  const report = {};
  for (const { slug, expectedCounts } of coursesToVerify) {
    const metaRaw = await fetchDoc(token, `courses/${slug}`);
    if (!metaRaw) {
      throw new Error(`Verification failed: /courses/${slug} does not exist!`);
    }
    const meta = fromFirestoreDoc(metaRaw);
    const settingsRaw = await fetchDoc(token, `courses/${slug}/config/settings`);
    if (!settingsRaw) {
      throw new Error(`Verification failed: /courses/${slug}/config/settings does not exist!`);
    }

    console.log(`\n   📘 Course: /courses/${slug}`);
    console.log(`      - name: "${meta.name}", slug: "${meta.slug}", status: "${meta.status}", logoUrl: "${meta.logoUrl}"`);

    const actualCounts = {};
    for (const colName of DATA_COLLECTIONS) {
      const actual = await countCollectionDocs(token, `courses/${slug}/${colName}`);
      const expected = expectedCounts[colName] ?? 0;
      actualCounts[colName] = actual;
      const statusMark = actual === expected ? '✅' : '⚠️';
      console.log(`      ${statusMark} ${colName.padEnd(16)}: ${actual} docs (expected ${expected})`);
      if (actual !== expected) {
        throw new Error(`Count mismatch on courses/${slug}/${colName}: expected ${expected}, got ${actual}`);
      }
    }
    console.log('      ✅ config/settings  : 1 doc');
    report[slug] = { meta, counts: actualCounts };
  }

  // Verify templates
  const tplMeta = await fetchDoc(token, 'templates/metadata');
  const tplExams = await fetchDoc(token, 'templates/exam_templates');
  const tplEvents = await fetchDoc(token, 'templates/event_templates');
  if (!tplMeta || !tplExams || !tplEvents) {
    throw new Error('Verification failed: missing one or more /templates/* documents.');
  }
  const tplExamsData = fromFirestoreDoc(tplExams);
  const tplEventsData = fromFirestoreDoc(tplEvents);
  const tplMetaData = fromFirestoreDoc(tplMeta);
  console.log('\n   🧩 Templates verified:');
  console.log(`      ✅ /templates/metadata        : ${(tplMetaData.tagCatalog || []).length} tags`);
  console.log(`      ✅ /templates/exam_templates  : ${(tplExamsData.items || []).length} exam templates`);
  console.log(`      ✅ /templates/event_templates : ${(tplEventsData.items || []).length} event templates`);

  return report;
}

async function run() {
  console.log(`🚀 Starting course-hanhaga setup & migration on project "${TARGET_PROJECT}"...`);
  const token = getFirebaseAccessToken();

  await deleteLegacyTestUsers(token);

  const hanhagaPkg = loadPackage('hanhaga-2026.hanhaga.json');
  const hashlamaPkg = loadPackage('hashlama-2026.hanhaga.json');

  const hanhagaExpected = await importCoursePackage(token, hanhagaPkg, {
    slug: 'hanhaga-2026',
    name: 'קורס הנהגה 2026',
    logoUrl: '/logo.png',
    status: 'active'
  });

  const hashlamaExpected = await importCoursePackage(token, hashlamaPkg, {
    slug: 'hashlama-2026',
    name: 'השלמה 2026',
    logoUrl: '/logo.png',
    status: 'active'
  });

  await seedTemplates(token, hanhagaPkg);

  await verifyMigration(token, [
    { slug: 'hanhaga-2026', expectedCounts: hanhagaExpected },
    { slug: 'hashlama-2026', expectedCounts: hashlamaExpected }
  ]);

  console.log('\n🎉 All setup, data migration, template seeding, and verification checks passed!');
}

run().catch((err) => {
  console.error('\n❌ Setup failed:', err);
  process.exit(1);
});
