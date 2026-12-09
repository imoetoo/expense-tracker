import type { SheetsConfig } from '../types';

export type Transport = (
  config: SheetsConfig,
  payload: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

/** Checks that a pasted address is an Apps Script web app URL. Returns a message, or null if it is fine. */
export function checkUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return 'Paste the web app URL from the Apps Script deployment.';
  // A local stand-in for the web app is allowed while developing.
  if (import.meta.env?.DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(trimmed)) return null;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(trimmed)) {
    return 'The URL should look like https://script.google.com/macros/s/…/exec. Copy the web app URL, not the spreadsheet URL.';
  }
  return null;
}

/**
 * Sends one request to the Apps Script web app.
 *
 * The body goes out as plain text on purpose. A JSON content type would make
 * the browser send a preflight request, and Apps Script does not answer those.
 */
export const postToSheet: Transport = async (config, payload) => {
  let response: Response;
  try {
    response = await fetch(config.url, {
      method: 'POST',
      body: JSON.stringify({ ...payload, secret: config.secret }),
      redirect: 'follow',
    });
  } catch {
    throw new Error('Could not reach Google Sheets. Check your internet connection and the web app URL.');
  }
  if (!response.ok) {
    throw new Error(`Google Sheets answered with status ${response.status}. Check the web app URL.`);
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await response.text());
  } catch {
    throw new Error(
      'The web app did not answer as expected. In the deployment, set "Who has access" to "Anyone".',
    );
  }
  if (!body.ok) {
    throw new Error(typeof body.error === 'string' ? body.error : 'Google Sheets rejected the request.');
  }
  return body;
};
