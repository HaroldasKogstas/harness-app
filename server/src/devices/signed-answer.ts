import type http from 'node:http';
import { apiHeaders } from './listener.ts';
import { answerHeader, answerText, bodyHash, signedHeaders } from './signed.ts';

export function sendSigned(req: http.IncomingMessage, res: http.ServerResponse, to: { deviceId: string; sign: (text: string) => string }, answer: unknown): void {
  const body = JSON.stringify(answer);
  res.writeHead(200, { ...apiHeaders(), 'Content-Type': 'application/json; charset=utf-8', [answerHeader]: to.sign(answerText(to.deviceId, String(req.headers[signedHeaders.nonce]), bodyHash(body))) }).end(body);
}
