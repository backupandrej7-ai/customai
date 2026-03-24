export function decodeBase64Content(contentBase64?: string) {
  if (!contentBase64) {
    return null;
  }

  return Buffer.from(contentBase64, "base64");
}
