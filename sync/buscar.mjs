// Busca contas, transações e faturas no Pluggy (Meu Pluggy) e grava dados/pluggy.json
// Credenciais: env PLUGGY_CLIENT_ID / PLUGGY_CLIENT_SECRET, ou segredos/pluggy.json
// Conexões: env FIN_CONFIG (json) ou segredos/config.json -> { items: { nome: itemId } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lerJson = (p) => { const s = fs.readFileSync(p, 'utf8'); return JSON.parse(s.slice(s.indexOf('{'))); };
const cfg = process.env.FIN_CONFIG ? JSON.parse(process.env.FIN_CONFIG) : lerJson(path.join(BASE, 'segredos', 'config.json'));
const cred = process.env.PLUGGY_CLIENT_ID
  ? { clientId: process.env.PLUGGY_CLIENT_ID, clientSecret: process.env.PLUGGY_CLIENT_SECRET }
  : lerJson(path.join(BASE, 'segredos', 'pluggy.json'));

const API = 'https://api.pluggy.ai';
const auth = await (await fetch(API + '/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cred) })).json();
if (!auth.apiKey) throw new Error('Falha ao autenticar no Pluggy');
const get = async (u) => { const r = await fetch(API + u, { headers: { 'X-API-KEY': auth.apiKey } }); if (!r.ok) throw new Error(r.status + ' ' + u); return r.json(); };

const d = new Date(); d.setMonth(d.getMonth() - 6);
const from = d.toISOString().slice(0, 10);
const out = { geradoEm: new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T'), bancos: [] };
out.emprestimos = [];
for (const [banco, itemId] of Object.entries(cfg.items)) {
  try { for (const l of (await get(`/loans?itemId=${itemId}`)).results) out.emprestimos.push({ banco, ...l }); } catch {}
  const accs = (await get(`/accounts?itemId=${itemId}`)).results;
  for (const conta of accs) {
    const transacoes = [];
    let url = `/v2/transactions?accountId=${conta.id}&dateFrom=${from}`;
    while (url) { const r = await get(url); transacoes.push(...r.results); url = r.next ? `/v2/transactions${r.next}` : null; }
    let faturas = [];
    if (conta.type === 'CREDIT') { try { faturas = (await get(`/bills?accountId=${conta.id}`)).results; } catch {} }
    out.bancos.push({ banco, conta, transacoes, faturas });
  }
}
fs.mkdirSync(path.join(BASE, 'dados'), { recursive: true });
fs.writeFileSync(path.join(BASE, 'dados', 'pluggy.json'), JSON.stringify(out));
console.log('buscar ok:', out.bancos.map((b) => `${b.banco}/${b.conta.type} ${b.transacoes.length}tx`).join(', '));
