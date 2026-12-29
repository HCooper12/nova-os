#!/usr/bin/env node
// Puts the weekly re-sign on launchd (every ten minutes, and at login).
//   node scripts/resign/install.mjs [--remove]
import { writeFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const label = 'com.novaos.resign';
const file = path.join(os.homedir(), 'Library/LaunchAgents', `${label}.plist`);
const logFile = path.join(os.homedir(), 'Library/Logs/nova-resign.log');
// the plain path: process.execPath under Homebrew names a version that an upgrade deletes
const node = ['/usr/local/bin/node', '/opt/homebrew/bin/node'].find(existsSync) || process.execPath;
const dom = `gui/${process.getuid()}`;
try { execFileSync('launchctl', ['bootout', `${dom}/${label}`], { stdio: 'ignore' }); } catch { /* was not loaded */ }
if (process.argv.includes('--remove')) { rmSync(file, { force: true }); console.log('removed'); process.exit(0); }
writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${node}</string><string>${path.join(here, 'run.mjs')}</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
<key>StartInterval</key><integer>600</integer>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>${logFile}</string>
<key>StandardErrorPath</key><string>${logFile}</string>
</dict></plist>
`);
execFileSync('launchctl', ['bootstrap', dom, file]);
console.log(`loaded ${label}; log ${logFile}`);
