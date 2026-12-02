// Course records (longest drive, closest to pin, aces). Stored in a small JSON
// file so they survive restarts on hosts with a persistent disk; on hosts with
// ephemeral disks they simply reset on redeploy.
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DIR, 'records.json');
let data = { courses: {}, matches: 0 };
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first run */ }
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data)); } catch (e) { console.warn('records save failed', e.message); }
  }, 1000);
}
const course = (id) => (data.courses[id] ||= { drive: null, closest: null, aces: [] });

export const records = {
  tryDrive(courseId, name, yards) {
    const c = course(courseId);
    if (!c.drive || yards > c.drive.yards) { const prev = c.drive; c.drive = { name, yards, at: Date.now() }; save(); return { name, yards, prev }; }
    return null;
  },
  tryClosest(courseId, name, yards) {
    const c = course(courseId);
    if (!c.closest || yards < c.closest.yards) { const prev = c.closest; c.closest = { name, yards, at: Date.now() }; save(); return { name, yards, prev }; }
    return null;
  },
  holeInOne(courseId, name) { const c = course(courseId); c.aces.unshift({ name, at: Date.now() }); c.aces = c.aces.slice(0, 10); save(); },
  matchPlayed() { data.matches = (data.matches || 0) + 1; save(); },
  all() { return data; },
};
