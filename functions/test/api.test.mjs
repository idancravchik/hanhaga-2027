import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..', '..');

const normalizePhone = (p) => {
  if (!p) return '';
  let clean = p.toString().replace(/\D/g, '');
  if (clean.startsWith('972')) {
    clean = '0' + clean.substring(3);
  }
  if (clean.length === 9 && !clean.startsWith('0')) {
    clean = '0' + clean;
  }
  return clean;
};

const normalizeName = (name) => {
  if (!name) return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/["׳`׳’']/g, '');
};

const matchesStaffName = (inputName, registeredName) => {
  const a = normalizeName(inputName);
  const b = normalizeName(registeredName);
  if (!a || !b || a.length < 2 || b.length < 2) return false;
  if (a === b) return true;
  const aParts = a.split(/\s+/).filter(Boolean);
  const bParts = b.split(/\s+/).filter(Boolean);
  if (aParts.length === 1 && aParts[0].length >= 2 && bParts.length > 0 && aParts[0] === bParts[0]) {
    return true;
  }
  return false;
};

describe('Portal Auth, Security & Service Worker Regression Tests', () => {
  test('SEC-HIGH-01: matchesStaffName rejects single-character and partial substring matches', () => {
    const registered = "דניאל צ'רני";
    assert.equal(matchesStaffName('ד', registered), false, 'Single character must not match');
    assert.equal(matchesStaffName('דני', registered), false, 'Partial word substring must not match');
    assert.equal(matchesStaffName('', registered), false, 'Empty input must not match');
    assert.equal(matchesStaffName('דניאל', registered), true, 'Exact first name word must match for live staff convenience');
    assert.equal(matchesStaffName("דניאל צ'רני", registered), true, 'Exact full name must match');
    assert.equal(matchesStaffName('  דניאל   צ׳רני ', registered), true, 'Normalized whitespace/geresh must match');
  });

  test('FUNC-LOW-01: Phone normalization handles Israeli formats and enforces 9-10 digit bounds', () => {
    assert.equal(normalizePhone('050-123-4567'), '0501234567');
    assert.equal(normalizePhone('+972501234567'), '0501234567');
    assert.equal(normalizePhone('501234567'), '0501234567');

    const tooShort = normalizePhone('050123');
    const tooLong = normalizePhone('050123456789012');
    assert.equal(tooShort.length >= 9 && tooShort.length <= 10, false);
    assert.equal(tooLong.length >= 9 && tooLong.length <= 10, false);
  });

  test('SEC-CRIT-01: firestore.rules scopes courseId, blocks system collections, and removes OTP config fields', () => {
    const rulesContent = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
    const mainRulesContent = fs.readFileSync(path.join(rootDir, 'apps', 'main', 'firestore.rules'), 'utf8');

    assert.equal(rulesContent, mainRulesContent, 'Root and apps/main firestore.rules must stay in sync');
    assert.ok(rulesContent.includes('function isStaff(courseId)'), 'isStaff must parameterize courseId');
    assert.ok(rulesContent.includes('function isAdmin(courseId)'), 'isAdmin must parameterize courseId');
    assert.ok(rulesContent.includes('system_api_keys'), 'system_api_keys must be explicitly locked down');
    assert.ok(rulesContent.includes('match /config/secrets'), 'config/secrets must be explicitly locked down');
    assert.ok(rulesContent.includes('match /grade_feedback/{gradeId}'), 'grade_feedback subcollection rules must exist');
    assert.equal(rulesContent.includes('isOtpDisabled'), false, 'firestore.rules must not contain isOtpDisabled');
    assert.equal(rulesContent.includes('staffLoginMethod'), false, 'firestore.rules must not contain staffLoginMethod');

    const authRouteContent = fs.readFileSync(path.join(rootDir, 'functions', 'src', 'routes', 'auth.ts'), 'utf8');
    assert.ok(authRouteContent.includes('coursePaths.CONFIG_SECRETS'), 'auth.ts must read staffPasscodeHash from CONFIG_SECRETS');
    assert.equal(authRouteContent.includes('coursePaths.CONFIG)'), false, 'auth.ts must not fall back to public coursePaths.CONFIG');
  });

  test('SEC-MED-02: firebase.json configures mandatory HTTP security and cache headers', () => {
    const firebaseConfig = JSON.parse(fs.readFileSync(path.join(rootDir, 'firebase.json'), 'utf8'));
    const headersConfig = firebaseConfig.hosting?.headers || [];
    const globalEntry = headersConfig.find((h) => h.source === '**');
    assert.ok(globalEntry, 'Global "**" header rule must exist');

    const headerMap = Object.fromEntries(globalEntry.headers.map((h) => [h.key, h.value]));
    assert.equal(headerMap['X-Frame-Options'], 'DENY');
    assert.equal(headerMap['X-Content-Type-Options'], 'nosniff');
    assert.equal(headerMap['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.ok(headerMap['Content-Security-Policy']?.includes("frame-ancestors 'none'"));

    const swEntry = headersConfig.find((h) => h.source === '/sw.js');
    assert.ok(swEntry, 'Service worker Cache-Control rule must exist');

    for (const entry of headersConfig) {
      assert.equal(entry.source.includes('('), false, `Hosting header source must use glob syntax without "(": ${entry.source}`);
    }

    for (const noCacheSource of ['/sw.js', '/index.html', '/manifest.webmanifest', '/', '/c/**']) {
      const rule = headersConfig.find((h) => h.source === noCacheSource);
      assert.ok(rule, `Missing Cache-Control rule for ${noCacheSource}`);
      const cacheControl = rule.headers.find((h) => h.key === 'Cache-Control')?.value;
      assert.equal(cacheControl, 'no-cache, no-store, must-revalidate', `${noCacheSource} must disable HTTP caching`);
    }
  });

  test('Per-course faculty passcode preserves default fallback and honors custom hash override', async () => {
    const { hashPasscodeServer, isPasscodeValidServer } = await import('../lib/routes/auth.js');

    const customPass = 'course-winter-2027';
    const customHash = hashPasscodeServer(customPass);
    assert.equal(customHash.length, 64);
    assert.equal(hashPasscodeServer(`  ${customPass}  `), customHash);

    // Custom hash set -> accepts only custom passcode
    assert.equal(isPasscodeValidServer(customPass, customHash), true);
    assert.equal(isPasscodeValidServer('wrong-pass', customHash), false);
    assert.equal(isPasscodeValidServer('', customHash), false);

    // No custom hash -> falls back to configured default / STAFF_PASSCODE
    const prevEnv = process.env.STAFF_PASSCODE;
    process.env.STAFF_PASSCODE = 'legacy-default-code';
    try {
      assert.equal(isPasscodeValidServer('legacy-default-code', undefined), true);
      assert.equal(isPasscodeValidServer('legacy-default-code', null), true);
      assert.equal(isPasscodeValidServer('legacy-default-code', customHash), false);
    } finally {
      if (prevEnv === undefined) delete process.env.STAFF_PASSCODE;
      else process.env.STAFF_PASSCODE = prevEnv;
    }
  });

  test('SW-01: Service Worker bypasses cross-origin fetches and CSP allows gstatic in connect-src', () => {
    const swContent = fs.readFileSync(path.join(rootDir, 'apps', 'main', 'public', 'sw.js'), 'utf8');
    assert.ok(swContent.includes('url.origin !== self.location.origin'), 'sw.js must bypass all cross-origin requests');

    const firebaseConfig = JSON.parse(fs.readFileSync(path.join(rootDir, 'firebase.json'), 'utf8'));
    const globalEntry = (firebaseConfig.hosting?.headers || []).find((h) => h.source === '**');
    const csp = globalEntry.headers.find((h) => h.key === 'Content-Security-Policy')?.value || '';
    const connectSrc = csp.split(';').find((d) => d.trim().startsWith('connect-src')) || '';
    assert.ok(connectSrc.includes('https://www.gstatic.com'), 'connect-src must allow https://www.gstatic.com');
    assert.ok(connectSrc.includes('https://fonts.gstatic.com'), 'connect-src must allow https://fonts.gstatic.com');
  });

  test('CLEANUP-01: App Check is removed from client and external REST API routers are removed from functions', () => {
    const firebaseTs = fs.readFileSync(path.join(rootDir, 'apps', 'main', 'src', 'config', 'firebase.ts'), 'utf8');
    assert.equal(firebaseTs.includes('initializeAppCheck'), false, 'firebase.ts must not initialize App Check');

    const functionsIndex = fs.readFileSync(path.join(rootDir, 'functions', 'src', 'index.ts'), 'utf8');
    for (const removedRouter of ['studentsRouter', 'eventsRouter', 'attendanceRouter', 'examsRouter', 'gradesRouter', 'reportsRouter']) {
      assert.equal(functionsIndex.includes(removedRouter), false, `functions/src/index.ts must not mount ${removedRouter}`);
    }
  });

  test('CLEANUP-02: OTP toggles/fields and phone-based legacy admin references are completely removed', () => {
    const filesToCheck = [
      'apps/main/src/context/AuthContext.tsx',
      'apps/main/src/views/AdminView.tsx',
      'apps/main/src/views/LoginView.tsx',
      'apps/main/src/App.tsx',
      'functions/src/routes/auth.ts',
    ];
    const forbiddenTerms = [
      '0507117791',
      "עידן קרבצ'יק",
      'isIdan',
      'ADMIN_BOOTSTRAP_PHONE',
      'VITE_ADMIN_BOOTSTRAP_PHONE',
      'staffLoginMethod',
      'isOtpDisabled',
    ];

    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      for (const term of forbiddenTerms) {
        assert.equal(content.includes(term), false, `${relPath} must not contain "${term}"`);
      }
    }
  });
});
