// A local stand-in for the Apps Script web app. It runs apps-script/Code.gs
// against an in-memory sheet, so the sync can be tried without a Google account.
//
//   npm run mock-sheet
//
// Then, with the dev server running, connect the app to the URL and secret it prints.
// GET /rows shows what the sheet holds.
import { createServer } from 'node:http';
import { loadScript } from './fakeAppsScript.ts';

const PORT = Number(process.env.PORT ?? 8787);
const SECRET = process.env.SECRET ?? 'dev-secret';
const script = loadScript(SECRET);

const server = createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Content-Type', 'application/json');

  if (request.method === 'GET') {
    response.end(JSON.stringify(script.sheet.cells, null, 2));
    return;
  }
  if (request.method !== 'POST') {
    response.statusCode = 405;
    response.end('{}');
    return;
  }

  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    let answer: unknown;
    try {
      answer = script.post(JSON.parse(body));
    } catch (error) {
      answer = { ok: false, error: String(error) };
    }
    response.end(JSON.stringify(answer));
  });
});

server.listen(PORT, () => {
  console.log(`Mock sheet running.\n  URL:    http://localhost:${PORT}/exec\n  Secret: ${SECRET}`);
});
