// Generates a VAPID key pair for Web Push (RFC 8292), with Node's Web Crypto (no dependency).
// Usage: node scripts/generate-vapid-keys.mjs
// Put VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in the web server environment only (INV-09).
// Changing the pair later invalidates every browser subscription: generate it once per environment.
const { subtle } = globalThis.crypto;

const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const publicRaw = Buffer.from(await subtle.exportKey('raw', pair.publicKey));
const jwk = await subtle.exportKey('jwk', pair.privateKey);

process.stdout.write(`VAPID_PUBLIC_KEY=${publicRaw.toString('base64url')}\n`);
process.stdout.write(`VAPID_PRIVATE_KEY=${jwk.d}\n`);
