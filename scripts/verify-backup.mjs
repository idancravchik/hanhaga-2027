#!/usr/bin/env node
/**
 * scripts/verify-backup.mjs
 * Disaster Recovery & Backup Integrity Verification
 *
 * Supports both multi-course manifests (`course-hanhaga`: `/courses/*` + `/templates/*`)
 * and legacy `/artifacts/*` manifests. Inspects manifest.json, validates JSON syntax,
 * SHA-256 checksums, matching document counts, and generated `.hanhaga.json` packages.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const backupsDir = path.join(rootDir, 'backups');

const targetDirName = process.argv[2];

function findLatestBackup() {
  if (!fs.existsSync(backupsDir)) {
    return null;
  }
  const entries = fs.readdirSync(backupsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(backupsDir, d.name, 'manifest.json')))
    .map((d) => ({
      name: d.name,
      mtime: fs.statSync(path.join(backupsDir, d.name, 'manifest.json')).mtimeMs
    }))
    .sort((a, b) => b.mtime - a.mtime);
  return entries.length > 0 ? path.join(backupsDir, entries[0].name) : null;
}

const targetPath = targetDirName
  ? (path.isAbsolute(targetDirName) ? targetDirName : path.join(backupsDir, targetDirName))
  : findLatestBackup();

if (!targetPath || !fs.existsSync(targetPath)) {
  console.error(`❌ [VERIFY] Target backup directory not found: ${targetPath || 'none'}`);
  process.exit(1);
}

console.log(`🔍 [VERIFY] Inspecting backup: ${targetPath}`);

const manifestPath = path.join(targetPath, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error(`❌ [VERIFY] Missing manifest.json in ${targetPath}`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (e) {
  console.error(`❌ [VERIFY] Failed to parse manifest.json:`, e);
  process.exit(1);
}

console.log(`📋 [VERIFY] Manifest info:`);
console.log(`   - Project: ${manifest.sourceProjectId || manifest.projectId}`);
if (manifest.schemaMode) console.log(`   - Schema Mode: ${manifest.schemaMode}`);
if (manifest.courseSlug) console.log(`   - Course Alias: ${manifest.courseSlug} (${manifest.courseName || ''})`);
if (manifest.courses) {
  console.log(`   - Courses: ${Object.keys(manifest.courses).join(', ')}`);
}
console.log(`   - Timestamp: ${manifest.timestamp}`);
console.log(`   - Total Collections: ${manifest.totalCollections}`);
console.log(`   - Total Documents: ${manifest.totalDocuments}`);

let errors = 0;
let countedDocs = 0;

for (const [colName, stats] of Object.entries(manifest.collections || {})) {
  const filePath = path.join(targetPath, stats.file);
  if (!fs.existsSync(filePath)) {
    console.error(`❌ [VERIFY] Collection file missing: ${stats.file}`);
    errors++;
    continue;
  }

  const stat = fs.statSync(filePath);
  if (stat.size === 0) {
    console.error(`❌ [VERIFY] Collection file is empty (0 bytes): ${stats.file}`);
    errors++;
    continue;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (stats.sha256) {
      const actualHash = crypto.createHash('sha256').update(raw).digest('hex');
      if (actualHash !== stats.sha256) {
        console.error(`❌ [VERIFY] SHA-256 mismatch in ${stats.file}`);
        errors++;
        continue;
      }
    }
    const content = JSON.parse(raw);
    if (!Array.isArray(content)) {
      console.error(`❌ [VERIFY] Collection ${colName} is not an array.`);
      errors++;
      continue;
    }

    countedDocs += content.length;
    if (content.length !== stats.count) {
      console.error(`❌ [VERIFY] Count mismatch in ${colName}: manifest says ${stats.count}, file has ${content.length}`);
      errors++;
    } else {
      console.log(`  ✅ ${colName.padEnd(32)}: ${String(content.length).padStart(4)} docs (${(stat.size / 1024).toFixed(1)} KB) - VALID`);
    }
  } catch (err) {
    console.error(`❌ [VERIFY] Failed to parse JSON in ${stats.file}:`, err.message);
    errors++;
  }
}

if (typeof manifest.totalDocuments === 'number' && countedDocs !== manifest.totalDocuments) {
  console.error(`❌ [VERIFY] Total document mismatch: manifest says ${manifest.totalDocuments}, counted ${countedDocs}`);
  errors++;
}

// Verify generated portable .hanhaga.json packages if listed in manifest
for (const pkgRef of manifest.packages || []) {
  const pkgFullPath = path.isAbsolute(pkgRef.file) ? pkgRef.file : path.join(rootDir, pkgRef.file);
  if (!fs.existsSync(pkgFullPath)) {
    console.error(`❌ [VERIFY] Portable package missing: ${pkgRef.file}`);
    errors++;
    continue;
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFullPath, 'utf8'));
    const { checksumSha256, ...rest } = pkg;
    const computed = crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex');
    if (pkg.schemaVersion !== '1.0' || computed !== checksumSha256) {
      console.error(`❌ [VERIFY] Portable package checksum/schema invalid: ${pkgRef.file}`);
      errors++;
    } else {
      console.log(`  ✅ Package ${String(pkgRef.slug || pkgRef.file).padEnd(24)}: schema 1.0 + SHA-256 - VALID`);
    }
  } catch (err) {
    console.error(`❌ [VERIFY] Failed to parse portable package ${pkgRef.file}:`, err.message);
    errors++;
  }
}

if (errors > 0) {
  console.error(`\n❌ [VERIFY] Verification failed with ${errors} error(s)!`);
  process.exit(1);
} else {
  console.log(`\n🎉 [VERIFY] Backup integrity 100% verified! All collections and documents are intact.`);
  process.exit(0);
}
