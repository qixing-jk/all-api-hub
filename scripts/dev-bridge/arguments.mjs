/** Returns the first non-empty value following a named command-line option. */
export function readOption(args, name) {
  const index = args.indexOf(name)
  return index >= 0 && args[index + 1] ? args[index + 1] : undefined
}
