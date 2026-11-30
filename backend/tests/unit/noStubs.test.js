'use strict';

// Guard: the milestone-1 hard-coded responses (src/stubs/contractExamples.js) must not come back.
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '../../src');

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

test('the stubs file is gone', () => {
  expect(fs.existsSync(path.join(SRC, 'stubs', 'contractExamples.js'))).toBe(false);
});

test('no source file (routes included) imports the stubs', () => {
  const files = jsFiles(SRC);
  expect(files.some((f) => f.includes(`${path.sep}routes${path.sep}`))).toBe(true);
  const offenders = files.filter((f) => /contractExamples|require\([^)]*stubs\//.test(fs.readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});

test('every route file is wired into app.js', () => {
  const app = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  for (const file of fs.readdirSync(path.join(SRC, 'routes'))) {
    expect(app).toContain(`./routes/${path.basename(file, '.js')}`);
  }
});
