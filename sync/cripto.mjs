// Criptografa dados/dados.json com a senha do app (env APP_SENHA) -> site/dados.enc.json
// AES-256-GCM com chave derivada por PBKDF2-SHA256; o app descriptografa no celular com WebCrypto.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const senha = process.env.APP_SENHA;
if (!senha || senha.length < 8) throw new Error('APP_SENHA ausente ou curta');
const dados = fs.readFileSync(path.join(BASE, 'dados', 'dados.json'));
const ITER = 310000;
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(senha, salt, ITER, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(dados), c.final(), c.getAuthTag()]);
const out = path.join(BASE, 'site');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'dados.enc.json'), JSON.stringify({ v: 1, iter: ITER, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64') }));
console.log('cripto ok:', ct.length, 'bytes');
