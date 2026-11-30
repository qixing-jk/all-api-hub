import path from "node:path"

export function nanoGptEvidenceName(prefix, name) {
  return prefix ? prefix + "-" + name : name
}

export function nanoGptEvidencePath(directory, prefix, name) {
  return path.join(directory, nanoGptEvidenceName(prefix, name))
}
