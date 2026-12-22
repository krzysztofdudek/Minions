export function check({ files: [file] }) {
  if (file.type === 'tests') return [{ message: 'lies in no known place under tests/: a test goes to behaviour/, programs/ or contracts/<area>/ as *.test.mjs, a simulated side to sim/<area>/, a helper beside those folders' }];
  if (file.type !== 'repository') return [];
  return [{ message: 'lies in no known place of the repository: give its kind of file a type in .lawcheck/law.yaml in the same change, or take it out' }];
}
