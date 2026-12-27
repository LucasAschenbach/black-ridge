// Only known production resources get a version. Leave dev, blob URLs,
// invite links and user-provided previews untouched.
const revisions = typeof __RIDGE_REVISIONS__ === "undefined" ? {} : __RIDGE_REVISIONS__;

export function assetURL(path) {
  const rev = revisions[path];
  return rev ? path + "?rev=" + rev : path;
}
