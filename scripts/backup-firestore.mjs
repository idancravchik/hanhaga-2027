#!/usr/bin/env node
/**
 * scripts/backup-firestore.mjs
 * Automated Firestore Disaster Recovery Backup & Offline Course Package Generator
 *
 * Supports:
 * - Multi-course schema (default `course-hanhaga`: `/courses/{courseId}/...` + `/templates/*`)
 * - Legacy single-course schema (`--project=hanhaga-2026` / `--project=hanhaga-2027` / `--legacy`: `/artifacts/{appId}/public/...`)
 *
 * Usage:
 *   npm run backup
 *   node scripts/backup-firestore.mjs --project=course-hanhaga
 *   node scripts/backup-firestore.mjs --project=hanhaga-2026 --as=hanhaga-2026 --name="קורס הנהגה 2026"
 *   node scripts/backup-firestore.mjs --project=hanhaga-2027 --as=hashlama-2026 --name="השלמה 2026"
 *
 * Runs read-only via Firebase CLI OAuth token (zero npm dependencies required).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const args = {};
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eqIdx = raw.indexOf('=');
    if (eqIdx === -1) {
      args[raw.slice(2)] = true;
    } else {
      args[raw.slice(2, eqIdx)] = raw.slice(eqIdx + 1);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const PROJECT_ID = String(args.project || 'course-hanhaga');
const ARTIFACT_ID = String(args['artifact-id'] || PROJECT_ID);
const COURSE_ALIAS = String(args.as || PROJECT_ID);
const COURSE_NAME = String(args.name || COURSE_ALIAS);
const FORCE_LEGACY = Boolean(args.legacy || args['artifact-id']);

const DEFAULT_COLLECTIONS = [
  'users',
  'exams',
  'grades',
  'attendance',
  'bulletin_boards',
  'events',
  'notes'
];

function getAccessToken() {
  const configPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
  if (!fs.existsSync(configPath)) {
    return null;
  }

  let config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const expiresAt = Number(config?.tokens?.expires_at || 0);

  if (!config?.tokens?.access_token || Date.now() >= expiresAt - 60_000) {
    console.log('🔄 [Firestore Backup] Refreshing Firebase CLI OAuth token...');
    try {
      execFileSync('firebase', ['projects:list'], {
        stdio: 'ignore',
        shell: process.platform === 'win32'
      });
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch {
      // Fall through to existing token if offline or CLI refresh unavailable
    }
  }

  return config.tokens?.access_token || null;
}

function encodeDocPath(relPath) {
  return relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function parseFirestoreValue(val) {
  if (!val || typeof val !== 'object') return val;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return parseFloat(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const values = val.arrayValue?.values || [];
    return values.map(parseFirestoreValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const res = {};
    for (const [k, v] of Object.entries(fields)) {
      res[k] = parseFirestoreValue(v);
    }
    return res;
  }
  return val;
}

function parseFirestoreDoc(doc) {
  const docId = doc.name.split('/').pop();
  const fields = doc.fields || {};
  const data = { id: docId, _docId: docId, _createTime: doc.createTime, _updateTime: doc.updateTime };
  for (const [k, v] of Object.entries(fields)) {
    data[k] = parseFirestoreValue(v);
  }
  return data;
}

async function discoverDataCollections(token, projectId, parentDocPath, defaults = DEFAULT_COLLECTIONS) {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeDocPath(parentDocPath)}:listCollectionIds`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: '{}'
    });
    if (!res.ok) return defaults;
    const data = await res.json();
    const discovered = Array.isArray(data.collectionIds) ? data.collectionIds : [];
    return Array.from(new Set([...defaults, ...discovered]));
  } catch {
    return defaults;
  }
}

async function fetchCollectionDocs(token, projectId, collectionPath) {
  const docs = [];
  let pageToken = '';
  do {
    const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeDocPath(collectionPath)}?pageSize=300${pageParam}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (res.status === 404) {
      return [];
    }

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Firestore REST error ${res.status} on ${collectionPath}: ${txt}`);
    }

    const data = await res.json();
    if (data.documents && Array.isArray(data.documents)) {
      for (const d of data.documents) {
        docs.push(parseFirestoreDoc(d));
      }
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return docs;
}

async function fetchSingleDoc(token, projectId, docPath) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeDocPath(docPath)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Firestore REST error ${res.status} on ${docPath}: ${txt}`);
  }

  const data = await res.json();
  return parseFirestoreDoc(data);
}

function writeJsonWithStats(baseDir, relativeFile, dataArray) {
  const fullPath = path.join(baseDir, relativeFile);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const jsonContent = JSON.stringify(dataArray, null, 2);
  fs.writeFileSync(fullPath, jsonContent, 'utf8');
  return {
    count: dataArray.length,
    file: relativeFile.replace(/\\/g, '/'),
    sha256: crypto.createHash('sha256').update(jsonContent).digest('hex'),
    bytes: Buffer.byteLength(jsonContent)
  };
}

function writePortablePackage(packagesDir, slug, payload) {
  fs.mkdirSync(packagesDir, { recursive: true });
  const payloadCanonical = JSON.stringify(payload);
  const checksumSha256 = crypto.createHash('sha256').update(payloadCanonical).digest('hex');
  const fullPackage = { checksumSha256, ...payload };

  const pkgPath = path.join(packagesDir, `${slug}.hanhaga.json`);
  fs.writeFileSync(pkgPath, JSON.stringify(fullPackage, null, 2), 'utf8');
  return {
    slug,
    file: path.relative(rootDir, pkgPath).replace(/\\/g, '/'),
    checksumSha256
  };
}

async function runMultiCourseBackup(token, courseDocs, now, timestamp) {
  const backupDir = path.join(rootDir, 'backups', `${PROJECT_ID}-${timestamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  console.log(`📚 [Firestore Backup] Multi-course mode detected (${courseDocs.length} courses).`);

  const manifest = {
    schemaMode: 'multi-course',
    sourceProjectId: PROJECT_ID,
    timestamp: now.toISOString(),
    totalCourses: courseDocs.length,
    totalCollections: 0,
    totalDocuments: 0,
    courses: {},
    packages: [],
    collections: {}
  };

  // 1. Save /courses metadata collection
  const coursesStats = writeJsonWithStats(backupDir, 'courses.json', courseDocs);
  manifest.collections.courses = coursesStats;
  manifest.totalCollections++;
  manifest.totalDocuments += coursesStats.count;
  console.log(`  📦 Backing up courses meta     ... ✅ ${String(coursesStats.count).padStart(4)} docs`);

  // 2. Save /templates collection (metadata, exam_templates, event_templates)
  process.stdout.write(`  📦 Backing up templates        ... `);
  const templateDocs = await fetchCollectionDocs(token, PROJECT_ID, 'templates');
  const tplStats = writeJsonWithStats(backupDir, 'templates.json', templateDocs);
  manifest.collections.templates = tplStats;
  manifest.totalCollections++;
  manifest.totalDocuments += tplStats.count;
  console.log(`✅ ${String(tplStats.count).padStart(4)} docs (${(tplStats.bytes / 1024).toFixed(1)} KB)`);

  // 3. Back up every course under /courses/{courseId}
  const packagesDir = path.join(rootDir, 'backups', 'packages');

  for (const courseMeta of courseDocs) {
    const slug = String(courseMeta.slug || courseMeta._docId);
    console.log(`\n  🎓 Course: ${slug} (${courseMeta.name || slug}) [${courseMeta.status || 'active'}]`);

    const subCollections = await discoverDataCollections(token, PROJECT_ID, `courses/${slug}`, [
      ...DEFAULT_COLLECTIONS,
      'config'
    ]);
    const dataCols = subCollections.filter((c) => c !== 'config');

    const packageData = {};
    const courseSummary = {
      name: courseMeta.name || slug,
      status: courseMeta.status || 'active',
      totalDocuments: 0,
      collections: {}
    };

    for (const colName of dataCols) {
      const colPath = `courses/${slug}/${colName}`;
      process.stdout.write(`     📦 ${colName.padEnd(18)} ... `);
      const docs = await fetchCollectionDocs(token, PROJECT_ID, colPath);
      packageData[colName] = docs;

      const stats = writeJsonWithStats(backupDir, path.join('courses', slug, `${colName}.json`), docs);
      manifest.collections[`${slug}/${colName}`] = stats;
      manifest.totalCollections++;
      manifest.totalDocuments += stats.count;
      courseSummary.totalDocuments += stats.count;
      courseSummary.collections[colName] = stats.count;
      console.log(`✅ ${String(stats.count).padStart(4)} docs (${(stats.bytes / 1024).toFixed(1)} KB)`);
    }

    // Config subcollection (settings or fallback config)
    process.stdout.write(`     📦 ${'config'.padEnd(18)} ... `);
    const configDocs = await fetchCollectionDocs(token, PROJECT_ID, `courses/${slug}/config`);
    const configDoc = configDocs.find((d) => d._docId === 'settings') || configDocs[0] || null;
    const cfgStats = writeJsonWithStats(backupDir, path.join('courses', slug, 'config.json'), configDocs);
    manifest.collections[`${slug}/config`] = cfgStats;
    manifest.totalCollections++;
    manifest.totalDocuments += cfgStats.count;
    courseSummary.totalDocuments += cfgStats.count;
    courseSummary.collections.config = cfgStats.count;
    console.log(`✅ ${String(cfgStats.count).padStart(4)} docs (${(cfgStats.bytes / 1024).toFixed(1)} KB)`);

    manifest.courses[slug] = courseSummary;

    const pkgPayload = {
      schemaVersion: '1.0',
      exportedAt: now.toISOString(),
      sourceProjectId: PROJECT_ID,
      course: {
        slug,
        name: courseMeta.name || slug,
        logoUrl: courseMeta.logoUrl || '/logo.png',
        status: courseMeta.status || 'active',
        createdAt: courseMeta.createdAt || courseMeta._createTime || now.toISOString()
      },
      config: configDoc || { staffLoginMethod: 'passcode', isSiteClosed: false },
      data: packageData
    };
    const pkgInfo = writePortablePackage(packagesDir, slug, pkgPayload);
    manifest.packages.push(pkgInfo);
  }

  fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`\n🎉 [Firestore Backup] Multi-course backup completed successfully!`);
  console.log(`   - Backup dir: ${backupDir}`);
  console.log(`   - Portable packages: ${manifest.packages.map((p) => p.file).join(', ')}`);
  console.log(`   - Total documents backed up: ${manifest.totalDocuments}`);
}

async function runLegacyBackup(token, now, timestamp) {
  const backupDir = path.join(rootDir, 'backups', `${COURSE_ALIAS}-${timestamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  console.log(`📦 [Firestore Backup] Legacy artifact mode (/artifacts/${ARTIFACT_ID}/...)`);
  const collections = await discoverDataCollections(token, PROJECT_ID, `artifacts/${ARTIFACT_ID}/public/data`);

  const manifest = {
    schemaMode: 'legacy-artifacts',
    sourceProjectId: PROJECT_ID,
    sourceArtifactId: ARTIFACT_ID,
    courseSlug: COURSE_ALIAS,
    courseName: COURSE_NAME,
    timestamp: now.toISOString(),
    totalCollections: 0,
    totalDocuments: 0,
    packages: [],
    collections: {}
  };

  const packageData = {};

  for (const colName of collections) {
    const colPath = `artifacts/${ARTIFACT_ID}/public/data/${colName}`;
    process.stdout.write(`  📦 Backing up ${colName.padEnd(16)} ... `);
    const docs = await fetchCollectionDocs(token, PROJECT_ID, colPath);
    packageData[colName] = docs;

    const stats = writeJsonWithStats(backupDir, `${colName}.json`, docs);
    manifest.collections[colName] = stats;
    manifest.totalDocuments += stats.count;
    manifest.totalCollections++;
    console.log(`✅ ${String(stats.count).padStart(4)} docs (${(stats.bytes / 1024).toFixed(1)} KB)`);
  }

  // Backup config document
  process.stdout.write(`  📦 Backing up config           ... `);
  const configDoc = await fetchSingleDoc(token, PROJECT_ID, `artifacts/${ARTIFACT_ID}/public/config`);
  const configDocs = configDoc ? [configDoc] : [];
  const cfgStats = writeJsonWithStats(backupDir, 'config.json', configDocs);
  manifest.collections.config = cfgStats;
  manifest.totalDocuments += cfgStats.count;
  manifest.totalCollections++;
  console.log(`✅ ${String(cfgStats.count).padStart(4)} docs (${(cfgStats.bytes / 1024).toFixed(1)} KB)`);

  // Generate portable .hanhaga.json course package
  const packagesDir = path.join(rootDir, 'backups', 'packages');
  const pkgInfo = writePortablePackage(packagesDir, COURSE_ALIAS, {
    schemaVersion: '1.0',
    exportedAt: now.toISOString(),
    sourceProjectId: PROJECT_ID,
    course: {
      slug: COURSE_ALIAS,
      name: COURSE_NAME,
      status: 'inactive',
      createdAt: configDoc?._createTime || now.toISOString()
    },
    config: configDoc || { staffLoginMethod: 'passcode', isSiteClosed: false },
    data: packageData
  });
  manifest.packages.push(pkgInfo);

  fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`\n🎉 [Firestore Backup] Backup completed successfully!`);
  console.log(`   - Backup dir: ${backupDir}`);
  console.log(`   - Portable package: ${pkgInfo.file}`);
  console.log(`   - Total documents backed up: ${manifest.totalDocuments}`);
}

async function runBackup() {
  console.log(`🚀 [Firestore Backup] Starting read-only backup of project "${PROJECT_ID}"...`);
  const token = getAccessToken();
  if (!token) {
    console.error('❌ [Firestore Backup] No active Firebase CLI token found. Please run `npx firebase login`.');
    process.exit(1);
  }

  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-');

  if (!FORCE_LEGACY) {
    const courseDocs = await fetchCollectionDocs(token, PROJECT_ID, 'courses');
    if (courseDocs.length > 0) {
      await runMultiCourseBackup(token, courseDocs, now, timestamp);
      return;
    }
  }

  await runLegacyBackup(token, now, timestamp);
}

runBackup().catch((err) => {
  console.error('❌ Fatal backup error:', err);
  process.exit(1);
});
