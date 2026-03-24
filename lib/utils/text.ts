export function normalizeWhitespace(input: string) {
  return input.replace(/\s+/g, " ").trim();
}

export function truncateText(input: string, maxLength = 4000) {
  if (input.length <= maxLength) {
    return input;
  }

  return `${input.slice(0, maxLength - 3)}...`;
}

export function tokenizeSearchTerms(input: string) {
  return normalizeWhitespace(input)
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((term) => term.length >= 2);
}

export function uniqueStrings(values: string[]) {
  return Array.from(new Set(values));
}
