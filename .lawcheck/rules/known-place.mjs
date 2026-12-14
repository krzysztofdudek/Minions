export function check({ files: [file] }) {
  if (file.type !== 'repository') return [];
  return [{ message: 'lies in no known place of the repository: give its kind of file a type in .lawcheck/law.yaml in the same change, or take it out' }];
}
