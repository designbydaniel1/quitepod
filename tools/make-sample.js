// Builds sample.js: sample shows for previews where the Apple directory can't be reached.
// Real episodes come from a copy of the Hashevaynu feed snapshot; the other shows are made up and say so.
// Run: node tools/make-sample.js path/to/hashevaynu/data.js
const fs = require('fs');
global.window = {}; eval(fs.readFileSync(process.argv[2], 'utf8'));
const cover = (bg, fg, label, motif) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="${bg}"/>${motif}` +
  `<text x="24" y="262" font-family="Inter,Helvetica,Arial,sans-serif" font-weight="800" font-size="${label.length > 14 ? 30 : 38}" fill="${fg}">${label.replace(/&/g, '&amp;')}</text></svg>`);
const ring = (c) => `<circle cx="230" cy="80" r="90" fill="none" stroke="${c}" stroke-width="22" opacity=".35"/><circle cx="230" cy="80" r="40" fill="${c}" opacity=".35"/>`;
const waves = (c) => [0, 1, 2, 3].map((i) => `<path d="M0 ${70 + i * 34} Q75 ${40 + i * 34} 150 ${70 + i * 34} T300 ${70 + i * 34}" fill="none" stroke="${c}" stroke-width="10" opacity="${0.45 - i * 0.08}"/>`).join('');
const bars = (c) => [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${150 + i * 22}" y="${40 + (i % 3) * 30}" width="12" height="${150 - (i % 3) * 30}" rx="6" fill="${c}" opacity=".4"/>`).join('');
const HV = [
  ['daf', 'Daf Yomi', '#1D4ED8', 'Daf Yomi', 'Religion'], ['mb', 'Mishnah Berurah Yomi', '#1E5A8A', 'Mishnah Berurah', 'Religion'],
  ['me', 'moonLight of Emuna', '#5B3FA0', 'moonLight', 'Religion'], ['ss', 'Semicha Shiurim', '#8A4B1F', 'Semicha', 'Religion'],
  ['ah', 'Assorted Halachos', '#166534', 'Halachos', 'Religion'], ['ch', 'Chassidus', '#7F1D1D', 'Chassidus', 'Religion']];
const shows = [], episodes = {};
HV.forEach(([key, name, bg, label, genre], i) => {
  const eps = window.EPISODES.filter((e) => e.series === key);
  if (!eps.length) return;
  const id = 'hv-' + key;
  shows.push({ id, name: 'Hashevaynu · ' + name, author: eps[0].speaker, art: cover(bg, '#fff', label, [ring, waves, bars][i % 3]('#fff')), genre, count: eps.length, sample: true });
  episodes[id] = eps.map((e) => ({ id: e.id, showId: id, title: e.title, date: e.date + 'T12:00:00Z', dur: e.dur, audio: e.audio, art: '', desc: '' }));
});
const MADE_UP = [
  ['The Daily Ten', 'News', '#0F172A', '#FBBF24', ['Today in ten minutes', 'The week ahead', 'What changed overnight', 'Three stories to know', 'Weekend catch-up']],
  ['Slow History', 'History', '#C2410C', '#FFF7ED', ['The long road to the printing press', 'Bridges that changed cities', 'A year without summer', 'How maps got accurate', 'The first libraries']],
  ['Build Small', 'Technology', '#15803D', '#ECFDF5', ['Shipping a tiny app', 'Why simple software lasts', 'Tools we stopped using', 'Making things offline-first', 'One feature at a time']],
  ['Quiet Science', 'Science', '#BE185D', '#FDF2F8', ['Why the sky is dark at night', 'How birds find north', 'The chemistry of bread', 'Sleep, explained', 'Tiny life in the soil']],
  ['Laugh Lines', 'Comedy', '#F59E0B', '#1F2937', ['The worst vacation ever', 'Awkward dinners', 'Phone calls with Grandma', 'Office birthday disasters', 'The wedding toast']],
  ['Money, Plainly', 'Business', '#0E7490', '#ECFEFF', ['Budgets that stick', 'What interest really costs', 'Saving for a home', 'Side projects and taxes', 'Index funds in plain words']],
  ['Long Run', 'Sports', '#B91C1C', '#FEF2F2', ['Training for a first marathon', 'Rest days matter', 'Shoes, honestly', 'Running in winter', 'The last mile']],
  ['Calm Body', 'Health', '#4D7C0F', '#F7FEE7', ['Breathing for focus', 'Walking every day', 'Simple strength', 'Eating slower', 'Screens and sleep']],
  ['Story Time Stars', 'Kids', '#7C3AED', '#F5F3FF', ['The moon who lost her glow', 'A dragon at the library', 'The brave little boat', 'Picnic on Mars', 'The secret garden gate']],
  ['Unsolved Lane', 'True crime', '#334155', '#F8FAFC', ['The missing painting', 'Footprints in the snow', 'The last train out', 'A letter with no name', 'The lighthouse keeper']]];
MADE_UP.forEach(([name, genre, bg, fg, topics], i) => {
  const id = 'demo-' + i;
  shows.push({ id, name, author: 'Sample show', art: cover(bg, fg, name, [ring, waves, bars][i % 3](fg)), genre, count: 40, sample: true });
  episodes[id] = topics.concat(topics.map((t) => t + ', part 2')).map((t, k) => ({ id: id + '-' + k, showId: id, title: `${40 - k}. ${t}`,
    date: new Date(Date.UTC(2026, 10, 30) - (k * 3 + i % 3) * 864e5).toISOString(), dur: (18 + ((k * 7 + i * 5) % 40)) * 60, audio: '', art: '', desc: '' }));
});
fs.writeFileSync(__dirname + '/../sample.js', '// Sample shows for previews. Built by tools/make-sample.js.\nwindow.QP_SAMPLE = ' + JSON.stringify({ shows, episodes }) + ';\n');
console.log(shows.length, 'shows', fs.statSync(__dirname + '/../sample.js').size, 'bytes');
