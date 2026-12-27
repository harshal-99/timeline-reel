// npm run wifi: serves the finished build (dist/ only) to phones on the same Wi-Fi, over HTTPS
// because browsers allow video encoding only on secure pages. Needs private/key.pem and cert.pem.
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { preview } from 'vite';

const cert = readFileSync('private/cert.pem');
const { X509Certificate } = await import('node:crypto');
const ip = new X509Certificate(cert).subjectAltName?.match(/IP Address:([\d.]+)/)?.[1];
if (!Object.values(networkInterfaces()).flat().some((n) => n?.address === ip)) throw new Error(`The certificate is for ${ip}, but this Mac now has a different address. Make a new one.`);
await preview({ preview: { host: ip, port: 5443, strictPort: true, https: { key: readFileSync('private/key.pem'), cert } } });
console.log(`https://${ip}:5443`);
