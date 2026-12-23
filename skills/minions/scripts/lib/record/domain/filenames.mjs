// The name of a file after a thing that has a name and no number: a check, a repository, a source, a version.
const NONE = 'no name';

// no name written out holds a space, so what stands for the missing one is nobody's
export const nameOf = (name) => (name ? encodeURIComponent(name).replace(/^\./, '%2E') : NONE);
export const nameIn = (text) => (text === NONE ? '' : decodeURIComponent(text));
