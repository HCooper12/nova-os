#!/usr/bin/env node
// THE WEEKLY RE-SIGN. launchd runs this every ten minutes (install.mjs); most
// runs read two dates and stop. When a signing has under three days left it
// gets Xcode to renew it, builds, installs over Wi-Fi and tells him once.
//   node scripts/resign/run.mjs            one pass
//   node scripts/resign/run.mjs --status   say what it knows, change nothing
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdir, readFile, writeFile, mkdir, rename, open, unlink, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { stepFor, needsHim, tooSoon, doneWords, ASIDE_EVERY } from './plan.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = process.env.NOVA_DATA_DIR || path.join(ROOT, 'server', 'data');
const STATE = path.join(DATA, 'resign.json');
const LOCK = path.join(DATA, 'resign.lock');
const WORK = path.join(os.homedir(), 'Library', 'Caches', 'nova-resign');
const PROFILES = path.join(os.homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles');
const APP = 'com.haydencooper.novaos';
const TARGETS = [
  { id: 'phone', name: 'iPhone', os: 'iOS', bundles: [APP, `${APP}.LiveActivity`], project: 'ios/App/App.xcodeproj', scheme: 'App', config: 'Debug', out: 'Debug-iphoneos' },
  { id: 'watch', name: 'Apple Watch', os: 'watchOS', bundles: [`${APP}.watch`, `${APP}.watch.widgets`], project: 'watch/NovaWatch.xcodeproj', scheme: 'NovaWatch', config: 'Release', out: 'Release-watchos' },
  // Mission Control (his yes, 29 Dec): built from its own folder, which is only
  // ever read; everything the build makes goes in this job's cache
  { id: 'mission', name: 'iPhone', app: 'Mission Control', os: 'iOS', bundles: ['com.haydencooper.missioncontrol', 'com.haydencooper.missioncontrol.widget'], project: path.join(os.homedir(), 'Projects/atlas-partner/ios/MissionControl.xcodeproj'), scheme: 'MissionControl', config: 'Release', out: 'Release-iphoneos' },
];
const run = promisify(execFile);
const sh = (cmd, args, timeout = 60e3) => run(cmd, args, { cwd: ROOT, timeout, maxBuffer: 64e6 });
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (n) => new Promise((r) => setTimeout(r, n));

async function profileOf(file) {
  const { stdout } = await sh('/usr/bin/security', ['cms', '-D', '-i', file]);
  const val = (k) => new RegExp(`<key>${k}</key>\\s*<(?:string|date)>([^<]+)<`).exec(stdout)?.[1] || null;
  return { file, bundle: val('application-identifier')?.replace(/^[A-Z0-9]+\./, '') || null, expires: val('ExpirationDate') };
}
async function profiles() {
  const files = (await readdir(PROFILES).catch(() => [])).filter((f) => f.endsWith('.mobileprovision'));
  return (await Promise.all(files.map((f) => profileOf(path.join(PROFILES, f)).catch(() => null)))).filter(Boolean);
}
async function screenLocked() {
  const { stdout } = await sh('/usr/sbin/ioreg', ['-n', 'Root', '-d1', '-a']);
  return /CGSSessionScreenIsLocked<\/key>\s*<true\/>/.test(stdout);
}
async function devices() {
  const out = path.join(WORK, 'devices.json');
  await sh('/usr/bin/xcrun', ['devicectl', 'list', 'devices', '--json-output', out]);
  return (JSON.parse(await readFile(out, 'utf8')).result?.devices || []).filter((d) => d.hardwareProperties?.reality !== 'simulated');
}
// Built with whatever signing exists; `renew` also lets it ask Apple for a new one
async function build(t, { renew = false } = {}) {
  const args = ['-project', t.project, '-scheme', t.scheme, '-configuration', t.config, '-destination', `generic/platform=${t.os}`, '-derivedDataPath', path.join(WORK, t.id), ...(renew ? ['-allowProvisioningUpdates'] : []), 'build'];
  try { await sh('/usr/bin/xcodebuild', args, 15 * 60e3); return { ok: true }; } catch (e) {
    const why = [...new Set(String(e.stdout || e.message).split('\n').filter((l) => /error:/.test(l)))].slice(0, 3).join(' | ') || e.message.slice(0, 300);
    return { ok: false, why, signing: /No Accounts|No profiles|provisioning|session has expired|signing/i.test(why) };
  }
}
async function install(t) {
  const dir = path.join(WORK, t.id, 'Build', 'Products', t.out);
  const app = path.join(dir, (await readdir(dir)).find((f) => f.endsWith('.app')));
  const d = (await devices()).find((x) => x.hardwareProperties?.platform === t.os);
  if (!d) return { ok: false, why: 'not listed' };
  let why;
  for (let i = 0; i < 3; i++) { // the first try often drops the tunnel
    try {
      await sh('/usr/bin/xcrun', ['devicectl', 'device', 'install', 'app', '--device', d.hardwareProperties.udid || d.identifier, app], 5 * 60e3);
      return { ok: true, expires: (await profileOf(path.join(app, 'embedded.mobileprovision'))).expires };
    } catch (e) { why = String(e.stderr || e.message).slice(0, 300); await sleep(8000); }
  }
  return { ok: false, why };
}
async function telegram(note) {
  try { process.loadEnvFile(path.join(ROOT, 'server', '.env')); } catch { /* no file: nothing to send with */ }
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: `${note.title}\n${note.body}` }), signal: AbortSignal.timeout(15e3) });
    log('telegram', r.ok ? 'sent' : `refused ${r.status}`, note.title);
    return r.ok;
  } catch (e) { log('telegram failed', e.name); return false; } // never the message: it can hold the token
}
async function tell(state, note) {
  const { getQuietHours, inQuietHours } = await import('../../server/lib/quietHours.js');
  if (inQuietHours(getQuietHours(), Date.now())) { state.toSay = note; return false; } // said on the first pass after
  const { sendPush } = await import('../../server/lib/push.js');
  const r = await sendPush({ ...note, tag: 'nova-resign', kind: 'nova-resign' });
  log('push', JSON.stringify(r), note.title, note.body);
  // no phone registered for push (29 Dec: none had been since early November):
  // his Nova chat in Telegram, which notifies too. Sent means confirmed sent.
  const said = r?.sent || r?.standby || await telegram(note);
  state.toSay = said ? null : note;
  return !state.toSay;
}

async function main() {
  const state = await readFile(STATE, 'utf8').then(JSON.parse, () => ({ installed: {} }));
  const save = async () => { const tmp = `${STATE}.tmp`; await writeFile(tmp, JSON.stringify(state, null, 2)); await rename(tmp, STATE); };
  const now = Date.now();
  let have = await profiles();
  const step = (t) => stepFor(t, { profiles: have, installed: state.installed, now });
  if (process.argv.includes('--status')) {
    console.log(JSON.stringify({ locked: await screenLocked(), steps: Object.fromEntries(TARGETS.map((t) => [t.id, step(t)])), state, profiles: have.map(({ bundle, expires }) => ({ bundle, expires })) }, null, 2));
    return;
  }
  if (state.toSay) { await tell(state, state.toSay); await save(); }
  if (TARGETS.every((t) => step(t) === 'rest') || tooSoon(state, now)) return;
  await mkdir(WORK, { recursive: true });

  const blocked = {};
  const toRenew = TARGETS.filter((t) => step(t) === 'renew');
  if (toRenew.length && await screenLocked()) for (const t of toRenew) blocked[t.id] = 'locked';
  else if (toRenew.length) {
    // Xcode keeps a signing until it ends. Set aside (never deleted), it asks
    // Apple for another; put back if none comes.
    const aside = [];
    const asideAt = typeof state.asideAt === 'object' && state.asideAt ? state.asideAt : {};
    const force = toRenew.filter((t) => now - (Date.parse(asideAt[t.id]) || 0) > ASIDE_EVERY);
    if (force.length) {
      state.asideAt = { ...asideAt, ...Object.fromEntries(force.map((t) => [t.id, new Date(now).toISOString()])) };
      await mkdir(path.join(WORK, 'aside'), { recursive: true });
      for (const p of have.filter((x) => force.some((t) => t.bundles.includes(x.bundle)))) {
        const to = path.join(WORK, 'aside', path.basename(p.file));
        await rename(p.file, to); aside.push([to, p.file]);
      }
    }
    try {
      for (const t of toRenew) { const b = await build(t, { renew: true }); log(t.id, 'renew by command', b.ok ? 'ok' : b.why); }
      have = await profiles();
      const still = toRenew.filter((t) => step(t) === 'renew');
      if (still.length) { // the Xcode app can read the account when the command cannot
        for (const t of still) await sh('/usr/bin/open', ['-g', '-j', '-a', 'Xcode', path.resolve(ROOT, t.project)]);
        for (let i = 0; i < 12 && toRenew.some((t) => step(t) === 'renew'); i++) { await sleep(10e3); have = await profiles(); }
      }
    } finally {
      for (const [from, to] of aside) if (!(await stat(to).catch(() => null)) && !have.some((p) => p.file === to)) await rename(from, to).catch(() => {});
      have = await profiles();
    }
    for (const t of toRenew) if (step(t) === 'renew') blocked[t.id] = 'signin';
  }

  const done = [];
  for (const t of TARGETS.filter((x) => step(x) === 'install')) {
    const b = await build(t);
    if (!b.ok) { log(t.id, 'build failed', b.why); blocked[t.id] = b.signing ? 'signin' : 'build'; continue; }
    const r = await install(t);
    if (!r.ok) { log(t.id, 'install failed', r.why); blocked[t.id] = 'away'; continue; }
    state.installed[t.id] = { at: new Date().toISOString(), expires: r.expires };
    done.push({ ...t, expires: r.expires });
    log(t.id, 'installed, good until', r.expires);
    await save();
  }
  if (Object.keys(blocked).length) log('blocked', JSON.stringify(blocked));
  if (done.length) await tell(state, doneWords(done));
  else {
    const [note, why] = TARGETS.filter((t) => blocked[t.id]).map((t) => [needsHim({ target: t, blocked: blocked[t.id], installed: state.installed, state, now }), blocked[t.id]]).find(([n]) => n) || [];
    if (note) { state.toldFor = why; state.toldAt = new Date(now).toISOString(); await tell(state, note); }
  }
  state.lastTry = { at: new Date().toISOString(), blocked };
  await save();
}

// one at a time; a lock older than an hour is from a run that died
if (!process.argv.includes('--status')) {
  const old = await stat(LOCK).catch(() => null);
  if (old && Date.now() - old.mtimeMs > 3600e3) await rm(LOCK, { force: true });
  try { await (await open(LOCK, 'wx')).close(); } catch { process.exit(0); }
}
let code = 0;
try { await main(); } catch (e) { log('failed', e.stack || e.message); code = 1; } finally { if (!process.argv.includes('--status')) await unlink(LOCK).catch(() => {}); }
process.exit(code);
