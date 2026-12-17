export function match(param) {
  return /^sitemap-(?:main|sports|non-sports|pokemon|one-piece|lorcana|magic-the-gathering|other-tcg|players|teams)(?:-[1-9]\d*)?\.xml$/.test(param);
}
