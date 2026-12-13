import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

function fail(msg) {
  errors.push(msg);
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Forbidden leftover root native template files & duplicate directories
const forbiddenPaths = [
  'app',
  'gradle',
  'build.gradle.kts',
  'settings.gradle.kts',
  'gradle.properties',
  'bun.lock',
  'services/opinions_flutter_client',
  'src/data/cn-math-taxonomy',
  'src/data/lifeGuideBook.json',
  'src/data/lifeGuideDocs.json',
];
for (const rel of forbiddenPaths) {
  if (fs.existsSync(path.join(ROOT, rel))) {
    fail(`Forbidden legacy/duplicate path exists: ${rel}`);
  }
}

// 2. Capacitor v7 dependency alignment & build scripts
const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const requiredCapPkgs = [
  '@capacitor/core',
  '@capacitor/android',
  '@capacitor/ios',
  '@capacitor/cli',
  '@capacitor/app',
  '@capacitor/splash-screen',
  '@capacitor/status-bar',
  '@capacitor/filesystem',
  '@capacitor/share',
  '@capacitor/keyboard',
  '@capacitor/local-notifications',
];
const majors = new Set();
for (const name of requiredCapPkgs) {
  const ver = pkg.dependencies?.[name];
  if (!ver) {
    fail(`Missing required Capacitor dependency in package.json dependencies: ${name}`);
  } else {
    const m = String(ver).match(/(\d+)\./);
    if (m) majors.add(m[1]);
  }
}
if (majors.size !== 1 || Number([...majors][0]) < 7) {
  fail(`Capacitor packages must all be aligned on unified major >= v7 (found majors: ${[...majors].join(', ')})`);
}
if (!String(pkg.scripts?.build || '').includes('verify-arch.mjs')) {
  fail('package.json "build" script must invoke node scripts/verify-arch.mjs');
}
if (!String(pkg.scripts?.['build:cap'] || '').includes('--mode capacitor')) {
  fail('package.json "build:cap" script must invoke vite build --mode capacitor');
}
if (!fs.existsSync(path.join(ROOT, 'src/utils/assetLoader.ts'))) {
  fail('Missing unified concurrency-safe loader: src/utils/assetLoader.ts');
}

// 3. capacitor.config.json verification
const capConfigPath = path.join(ROOT, 'capacitor.config.json');
if (!fs.existsSync(capConfigPath)) {
  fail('Missing capacitor.config.json');
} else {
  const capCfg = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
  if (capCfg.appId !== 'com.joyousure.icalendar') {
    fail(`capacitor.config.json appId must be "com.joyousure.icalendar", got "${capCfg.appId}"`);
  }
  if (capCfg.appName !== 'iCalendar') {
    fail(`capacitor.config.json appName must be "iCalendar", got "${capCfg.appName}"`);
  }
  if (capCfg.webDir !== 'dist') {
    fail(`capacitor.config.json webDir must be "dist", got "${capCfg.webDir}"`);
  }
  if (capCfg.plugins?.CapacitorHttp?.enabled !== true) {
    fail('capacitor.config.json plugins.CapacitorHttp.enabled must be true');
  }
  if (capCfg.plugins?.StatusBar?.overlaysWebView !== false) {
    fail('capacitor.config.json plugins.StatusBar.overlaysWebView must be false');
  }
}

// 4. Zero relative /api/ calls & zero SimpleCalendar refs in src/ and root configs
const srcFiles = walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js', '.jsx']);
const apiPattern = /(['"`])\/api\//;
const legacyBrandPattern = /SimpleCalendar|simplecalendar/i;

for (const file of srcFiles) {
  const rel = path.relative(ROOT, file);
  const content = fs.readFileSync(file, 'utf8');
  if (apiPattern.test(content)) {
    fail(`Relative /api/ call forbidden in client source: ${rel}`);
  }
  if (legacyBrandPattern.test(content)) {
    fail(`Legacy SimpleCalendar reference found in: ${rel}`);
  }
}

for (const cfgRel of ['capacitor.config.json', 'package.json', 'index.html']) {
  const full = path.join(ROOT, cfgRel);
  if (fs.existsSync(full)) {
    const content = fs.readFileSync(full, 'utf8');
    if (legacyBrandPattern.test(content)) {
      fail(`Legacy SimpleCalendar reference found in: ${cfgRel}`);
    }
  }
}

// 5. Required Opinions modular structure & lazy App.tsx loading checks
const requiredOpinionsFiles = [
  'src/services/opinions/types.ts',
  'src/services/opinions/http.ts',
  'src/services/opinions/interceptor.ts',
  'src/services/opinions/parser.ts',
  'src/services/opinions/scraper.ts',
];
for (const rel of requiredOpinionsFiles) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    fail(`Missing Opinions service module: ${rel}`);
  }
}

const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
const lazyExpected = [
  'WeekView',
  'DayView',
  'DateScheduleModal',
  'EventDetailModal',
  'SearchModal',
  'SettingsModal',
  'PrivacyBadgeModal',
  'VoiceModal',
];
for (const comp of lazyExpected) {
  const lazyRe = new RegExp(`const\\s+${comp}\\s*=\\s*lazy\\(`);
  if (!lazyRe.test(appTsx)) {
    fail(`Component ${comp} must be lazy-loaded via React.lazy() in src/App.tsx`);
  }
}

// 6. Validate externalized JSON packs under public/data & public/k12-data/mappings
for (const reqJson of ['public/data/lifeGuideBook.json', 'public/data/lifeGuideDocs.json']) {
  if (!fs.existsSync(path.join(ROOT, reqJson))) {
    fail(`Missing externalized runtime data file: ${reqJson}`);
  }
}
for (const jsonDir of ['public/data', 'public/k12-data/mappings']) {
  const fullDir = path.join(ROOT, jsonDir);
  if (!fs.existsSync(fullDir)) continue;
  for (const file of walkFiles(fullDir, ['.json'])) {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      fail(`Invalid JSON in ${path.relative(ROOT, file)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

// 7. vite.config.ts chrome79 target check
const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
if (!/target:\s*['"]chrome79['"]/.test(viteCfg)) {
  fail('vite.config.ts build.target must be "chrome79" for Android 9+ compatibility');
}

if (errors.length > 0) {
  console.error('\n[verify-arch] Architecture gate FAILED with the following violations:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  console.error('');
  process.exit(1);
}

console.log('[verify-arch] All architecture, Capacitor, data-split, and lazy-load gates PASSED.');
