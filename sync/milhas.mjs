// Preço do milheiro e promoções de milhas, para a área Milhas do app.
// Fonte: Milha News (milhanews.com.br), dados abertos CC BY 4.0. Não usa chave e não envia nada seu.
// Se o site falhar, mantém o último arquivo (se houver); a atualização das finanças nunca para por causa disto.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://milhanews.com.br', ARQ = path.join(BASE, 'dados', 'milhas.json');
// o site às vezes não atende a nuvem na primeira: tenta até 3 vezes
const ler = async (p) => {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(SITE + p, { headers: { 'user-agent': 'Mozilla/5.0 (painel de milhas)' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(p + ' respondeu ' + r.status);
      return await r.text();
    } catch (e) { if (k === 2) throw e; await new Promise((f) => setTimeout(f, 3000 * (k + 1))); }
  }
};
const texto = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const iso = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const num = (s) => { const m = /(\d[\d.]*,\d{2}|\d+(?:\.\d+)?)/.exec(s || ''); return m ? parseFloat(m[1].includes(',') ? m[1].replace(/\./g, '').replace(',', '.') : m[1]) : null; };

// linhas da tabela "histórico de bônus": Publicada | Programa (de quem) | Tipo | Bônus | Milheiro | Validade | Promoção
export function lerPromos(html) {
  const tab = /<table[\s\S]*?<\/table>/.exec(html);
  if (!tab) return [];
  return [...tab[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((l) => [...l[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1])).filter((c) => c.length >= 7).map((c) => {
    const sub = /<span class="sub">([\s\S]*?)<\/span>/.exec(c[1]), url = /href="([^"]+)"/.exec(c[6]);
    return {
      data: iso(c[0]), programa: texto(c[1].replace(/<span[\s\S]*$/, '')), de: sub ? texto(sub[1]).replace(/^de /, '') : null,
      tipo: /compra/i.test(texto(c[2])) ? 'compra' : 'transferencia', bonus: num(texto(c[3])), milheiro: /R\$/.test(c[4]) ? num(texto(c[4])) : null,
      ate: iso(texto(c[5])), titulo: texto(c[6]), url: url && url[1].startsWith('/') ? SITE + url[1] : null,
    };
  }).filter((p) => p.data && p.ate && p.programa && p.titulo);
}
export function lerPrecos(json) {
  const o = {};
  for (const [nome, serie] of Object.entries(json.dados || {})) {
    const dias = Object.entries(serie).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && v > 0).sort();
    if (dias.length) o[nome] = dias.slice(-90);
  }
  return o;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [h, j] = await Promise.all([ler('/historico-de-bonus/'), ler('/dados/milheiro.json')]);
    const promos = lerPromos(h), precos = lerPrecos(JSON.parse(j));
    if (!promos.length || !precos['LATAM Pass']) throw new Error('a página mudou de formato');
    fs.mkdirSync(path.dirname(ARQ), { recursive: true });
    fs.writeFileSync(ARQ, JSON.stringify({ em: new Date().toISOString(), precos, promos }), 'utf8');
    console.log(`milhas: ${promos.length} promoções lidas, preços de ${Object.keys(precos).length} programas`);
  } catch (e) { console.log('milhas: sem atualização agora (' + e.message + ')'); }
}
