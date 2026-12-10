/** Turns a provider error into a message a person can act on. */
export function describeIonError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/401|unauthori[sz]ed|invalid.*token/i.test(text)) {
    return 'The provider rejected the access token or key. Check your .env.local.';
  }
  if (/404/.test(text)) return 'The asset is not available to this account.';
  if (/failed to fetch|network/i.test(text)) return 'Network error while contacting the provider.';
  return text;
}
