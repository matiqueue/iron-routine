#!/usr/bin/env node
/**
 * Iron Routine — 1-Command Production Release Orchestrator
 *
 * Usage:
 *   npm run release:patch           # Bump patch, verify, push dev+main+tag, upload iOS to ASC
 *   npm run release:minor           # Bump minor, verify, push dev+main+tag, upload iOS to ASC
 *   node scripts/release.mjs patch --skip-ios   # Skip local Xcode iOS archive/upload
 */
import { execSync } from 'child_process';
import fs from 'fs';

const bumpType = process.argv[2] || 'patch';
const skipIos = process.argv.includes('--skip-ios');

if (!['patch', 'minor', 'major'].includes(bumpType)) {
  console.error('Usage: node scripts/release.mjs <patch|minor|major> [--skip-ios]');
  process.exit(1);
}

const run = (cmd, opts = {}) => {
  console.log(`\n▶ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', ...opts });
};

const currentBranch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();
if (currentBranch !== 'dev') {
  console.error(`❌ Must run release from "dev" branch (currently on "${currentBranch}").`);
  process.exit(1);
}

const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
if (dirty) {
  console.error('❌ Working tree has uncommitted changes. Commit or stash them before releasing.');
  process.exit(1);
}

// 1. Pre-release verification gates
run('./node_modules/.bin/tsc --noEmit');
run('npm test');
run('npx expo config --type public > /dev/null');
run('cd website && ./node_modules/.bin/tsc --noEmit && npm run build');

// 2. Atomic SemVer bump
run(`node scripts/bump-version.mjs ${bumpType}`);
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const tag = `v${version}`;

// 3. Commit on dev, merge to main, push tag (triggers Vercel prod + Android GitHub Release!)
run('git add -A');
run(`git commit -m "chore(release): bump version to ${tag}"`);
run('git push origin dev');
run('git checkout main');
run('git pull --ff-only origin main');
run(`git merge --no-ff dev -m "Release ${tag}"`);
run(`git tag -a ${tag} -m "Iron Routine ${tag}"`);
run('git push origin main');
run(`git push origin ${tag}`);
run('git checkout dev');

console.log(`\n✅ GitHub main & tag ${tag} pushed -> Vercel Production + Android Release workflow triggered!`);

// 4. Archive & upload iOS build to App Store Connect (uses local Apple Distribution cert per ADR-02)
if (!skipIos) {
  run('bash scripts/release-ios-appstore.sh');
  console.log(`\n🚀 iOS ${tag} uploaded to App Store Connect!`);
}
