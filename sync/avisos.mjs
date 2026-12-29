// Avisos no celular (Web Push): contas a vencer, dinheiro que entrou, "pagou" da Cobrança e milhas baratas.
// node sync/avisos.mjs          -> depois de cada atualização da nuvem
// node sync/avisos.mjs rapido   -> quando um celular grava no ramo "dados" (confirmação, teste e Cobrança)
// Cada celular grava só o próprio registro em avisos.enc.json; o que já saiu fica em avisos-enviados.enc.json
// (ramo "dados", os dois cifrados com casaChave). O texto do aviso vai cifrado até o celular (RFC 8291).
// O registro desta execução é público: aqui só se imprime contagem, nunca nome, valor, texto ou endereço.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.AVISOS_API || 'https://api.github.com';
const DIA = 864e5;
const u64 = (b) => Buffer.from(b).toString('base64url'), d64 = (s) => Buffer.from(s, 'base64url');
const BRL = (n) => (n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dm = (s) => s.slice(8, 10) + '/' + s.slice(5, 7);
const dias = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DIA);
const lista = (xs) => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' e ' + xs[xs.length - 1];
export const marca = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
class Falha extends Error {} // só estas mensagens podem aparecer no registro público

// ---------- arquivos cifrados do ramo "dados" ----------
const derivar = (senha, salt, iter) => crypto.pbkdf2Sync(senha, salt, iter, 32, 'sha256');
export function abrir(e, senha) {
  const ct = Buffer.from(e.ct, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', derivar(senha, Buffer.from(e.salt, 'base64'), e.iter), Buffer.from(e.iv, 'base64'));
  d.setAuthTag(ct.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]));
}
export function fechar(o, senha) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), iter = 310000, c = crypto.createCipheriv('aes-256-gcm', derivar(senha, salt, iter), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(o)), c.final(), c.getAuthTag()]);
  return { v: 1, iter, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64') };
}
function nuvem(cfg) {
  const url = (a) => `${API}/repos/${cfg.repo}/contents/${a}`;
  const cab = (tipo) => ({ Accept: `application/vnd.github${tipo || ''}+json`, Authorization: 'Bearer ' + cfg.empresaToken, 'user-agent': 'app' });
  return {
    async ler(arq, senha) {
      const r = await fetch(url(arq) + '?ref=dados', { headers: cab(), signal: AbortSignal.timeout(20000) });
      if (r.status === 404) return { dados: null, sha: undefined };
      if (!r.ok) throw new Falha('github respondeu ' + r.status);
      const j = await r.json();
      let txt = j.content ? Buffer.from(j.content, 'base64').toString('utf8') : '';
      if (!txt) txt = await (await fetch(url(arq) + '?ref=dados', { headers: cab('.raw'), signal: AbortSignal.timeout(20000) })).text(); // acima de 1 MB
      try { return { dados: abrir(JSON.parse(txt), senha), sha: j.sha }; } catch { throw new Falha(arq.split('.')[0] + ' não abriu com a chave atual'); }
    },
    async gravar(arq, obj, sha, senha) {
      const corpo = { message: 'Avisos enviados', branch: 'dados', content: Buffer.from(JSON.stringify(fechar(obj, senha))).toString('base64'), sha };
      return (await fetch(url(arq), { method: 'PUT', headers: cab(), body: JSON.stringify(corpo), signal: AbortSignal.timeout(20000) })).status;
    },
  };
}

// ---------- envio: texto cifrado para o celular (RFC 8291) e assinatura do remetente (VAPID, RFC 8292) ----------
const hkdf = (sal, base, info, n) => Buffer.from(crypto.hkdfSync('sha256', base, sal, info, n));
export function cifrarPush(texto, sub, fixo = {}) {
  const ec = crypto.createECDH('prime256v1');
  if (fixo.privada) ec.setPrivateKey(fixo.privada); else ec.generateKeys();
  const meu = ec.getPublicKey(), dele = d64(sub.p256dh), sal = fixo.sal || crypto.randomBytes(16);
  const base = hkdf(d64(sub.auth), ec.computeSecret(dele), Buffer.concat([Buffer.from('WebPush: info\0'), dele, meu]), 32);
  const chave = hkdf(sal, base, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(sal, base, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', chave, nonce), tam = Buffer.alloc(4); tam.writeUInt32BE(4096);
  return Buffer.concat([sal, tam, Buffer.from([meu.length]), meu, c.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
export function assinatura(endpoint, push, agora = Date.now()) {
  const pub = d64(push.publica), parte = (o) => u64(JSON.stringify(o));
  const chave = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: push.privada, x: u64(pub.subarray(1, 33)), y: u64(pub.subarray(33, 65)) } });
  const t = parte({ typ: 'JWT', alg: 'ES256' }) + '.' + parte({ aud: new URL(endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: 'https://example.com' });
  return `vapid t=${t}.${u64(crypto.sign('sha256', Buffer.from(t), { key: chave, dsaEncoding: 'ieee-p1363' }))}, k=${push.publica}`;
}
// O iPhone (iOS 18.4 ou mais novo) mostra este formato sozinho; nos outros, quem mostra é o sw.js
// "Topic": aviso novo do mesmo assunto troca o que ainda não foi entregue. A Apple recusa (400 BadWebPushTopic) os tamanhos
// que não fecham em base64, como "teste"; por isso vai a marca, que tem sempre 16 letras.
export const pacote = (a, site) => JSON.stringify({ web_push: 8030, notification: { title: a.titulo, body: a.texto, lang: 'pt-BR', tag: a.tag, navigate: site + '#ir=' + a.ir } });
async function enviar(ap, a, push, site) {
  const espera = [0, 3000, 8000];
  for (let k = 0; k < espera.length; k++) {
    if (espera[k]) await new Promise((r) => setTimeout(r, process.env.AVISOS_API ? 5 : espera[k]));
    try {
      const r = await fetch(ap.sub.endpoint, {
        method: 'POST', signal: AbortSignal.timeout(15000), body: cifrarPush(pacote(a, site), ap.sub),
        headers: { TTL: String(a.vale), Urgency: a.urgente ? 'high' : 'normal', Topic: marca(a.topico), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: assinatura(ap.sub.endpoint, push) },
      });
      if (r.ok) return { ok: true };
      if (r.status === 404 || r.status === 410) return { fora: true };
      if (r.status !== 429 && r.status < 500) {
        let m = ''; try { m = JSON.parse(await r.text()).reason || ''; } catch {}
        return { recusado: r.status + (/^[A-Za-z]{3,40}$/.test(m) ? ' ' + m : '') };
      }
    } catch {}
  }
  return {}; // sem resposta: tenta de novo na próxima atualização
}

// ---------- o que avisar (cada regra devolve no máximo um aviso, com os ids do que ele cobre) ----------
const curto = (n) => n.replace(/ (Signature|Bradescard|Platinum|Gold)$/, '').replace('Empréstimo pessoal', 'Empréstimo');
export function deContas(D, ja, valores) {
  const pega = (n) => (D.venc || []).filter((v) => v.valor > 0 && dias(v.data, D.hoje) === n).map((v) => ({ nome: curto(v.nome), valor: v.valor, id: `conta|${v.nome}|${v.data}|${n}` })).filter((v) => !ja(v.id));
  const hoje = pega(0), amanha = pega(1);
  if (!hoje.length && !amanha.length) return null;
  const item = (v) => valores ? `${v.nome} ${BRL(v.valor)}` : v.nome;
  const tit = (l, q) => l.length === 1 ? `Vence ${q}: ${l[0].nome}` : `Vencem ${q}: ${l.length} contas`;
  const det = (l) => (l.length > 1 ? lista(l.map(item)) + '.' : '') + (valores ? (l.length > 1 ? ' Total: ' : '') + BRL(l.reduce((s, v) => s + v.valor, 0)) + '.' : '');
  const texto = hoje.length ? [det(hoje), 'Se já pagou, ignore.', amanha.length ? `Amanhã: ${lista(amanha.map(item))}.` : ''] : [det(amanha) || 'Toque para ver o valor no app.'];
  return { ids: [...hoje, ...amanha].map((v) => v.id), titulo: hoje.length ? tit(hoje, 'hoje') : tit(amanha, 'amanhã'), texto: texto.filter(Boolean).join(' '), ir: 'contas', tag: 'contas-' + D.hoje, topico: 'contas', vale: 14 * 3600, urgente: true };
}
export function deEntradas(E, ja, valores, desde) {
  const novas = (E || []).filter((x) => (!x.em || Date.parse(x.em) > desde) && !ja('entrada|' + x.id));
  if (!novas.length) return null;
  const total = BRL(novas.reduce((s, x) => s + x.valor, 0));
  const texto = novas.length === 1 ? `${novas[0].nome}, no ${novas[0].conta}.` : lista(novas.slice(0, 5).map((x) => x.nome + (valores ? ' ' + BRL(x.valor) : '') + ` (${x.conta})`)) + '.';
  return { ids: novas.map((x) => 'entrada|' + x.id), titulo: 'Entrou dinheiro' + (valores ? ': ' + total : ''), texto, ir: 'gastos', tag: 'entrada-' + marca(novas[0].id), topico: 'entradas', vale: 2 * 86400 };
}
// "bom para comprar" = pelo menos 3% abaixo do valor de mercado, a mesma conta do selo "Vale" no app (veredito, em index.html).
// Só compra direta: nas transferências o preço da fonte às vezes é exemplo ou teto, não custo.
export function deMilhas(D, ja) {
  const M = D.milhas || {}, px = Object.fromEntries((M.precos || []).map((p) => [p.nome, p.valor])), melhor = {};
  for (const p of M.promos || []) {
    const r = p.tipo === 'compra' && p.milheiro && px[p.programa] ? p.milheiro / px[p.programa] : 9;
    if (p.ate >= D.hoje && r >= 0.4 && r <= 0.97 && !(melhor[p.programa] && melhor[p.programa].milheiro <= p.milheiro)) melhor[p.programa] = p;
  }
  return Object.values(melhor).map((p) => ({ ...p, id: `milhas|${p.programa}|${p.milheiro}|${p.ate}` })).filter((p) => !ja(p.id)).map((p) => ({
    ids: [p.id], titulo: `Milhas ${p.programa} abaixo do valor`, ir: 'milhas', tag: 'milhas-' + p.programa, topico: 'milhas-' + p.programa.toLowerCase(), vale: 2 * 86400,
    texto: `${BRL(p.milheiro)} por mil, e elas valem ${BRL(px[p.programa])}. Até ${dm(p.ate)}. Confira se o preço exige o clube e compre só com a viagem já escolhida.`,
  }));
}
export function deCobranca(C, ja, valores, ap, aparelhos, agora) {
  const nomes = new Map((C.clientes || []).map((c) => [c.id, c.nome]));
  const novos = (C.lanc || []).filter((l) => l.tipo === 'pagou' && !l.mov && !/^pix-/.test(l.id) && l.por !== ap.id && (l.ts || 0) > Math.max(ap.desde, agora - 3 * DIA) && !ja('pagou|' + l.id));
  if (!novos.length) return null;
  const v = (l) => l.qtd * l.preco, nome = (l) => nomes.get(l.cli) || 'Cliente', donos = [...new Set(novos.map((l) => (aparelhos.find((a) => a.id === l.por) || {}).dono))];
  const quem = donos.length === 1 && donos[0] ? donos[0] + ' marcou na Cobrança' : 'Marcado na Cobrança', l = novos[0];
  const um = novos.length === 1;
  return { ids: novos.map((x) => 'pagou|' + x.id), ir: 'cobranca', tag: 'pagou-' + marca(l.id), topico: 'cobranca', vale: 2 * 86400, urgente: true,
    titulo: (um ? nome(l) + ' pagou' + (valores ? ' ' : '') : novos.length + ' pagamentos marcados' + (valores ? ': ' : '')) + (valores ? BRL(novos.reduce((s, x) => s + v(x), 0)) : ''),
    texto: um ? `${quem}${l.nome && l.prod ? `: ${l.qtd} × ${l.nome}` : ''}${l.forma === 'dinheiro' ? ', em dinheiro' : l.forma === 'pix' ? ', por Pix' : ''}.` : `${quem}: ${lista(novos.slice(0, 6).map((x) => nome(x) + (valores ? ' ' + BRL(v(x)) : '')))}.` };
}
export function doAparelho(ap, ja, agora) {
  const base = { ir: 'avisos', topico: 'app', vale: 3600, urgente: true }, r = [];
  if (ap.desde > agora - 2 * DIA && !ja('oi|' + ap.desde)) r.push({ ...base, ids: ['oi|' + ap.desde], titulo: 'Avisos ligados', texto: 'Este celular já recebe os avisos do Finanças da casa.', tag: 'app-oi' });
  if (ap.teste > agora - DIA && !ja('teste|' + ap.teste)) r.push({ ...base, topico: 'teste', ids: ['teste|' + ap.teste], titulo: 'Teste dos avisos', texto: 'Está funcionando neste celular.', tag: 'app-teste-' + ap.teste });
  return r;
}
export function montar({ aparelhos, S, D, E, C, rapido, agora }) {
  const hora = +new Date(agora).toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' }), acordado = hora >= 7 && hora < 22;
  return aparelhos.flatMap((ap) => {
    const ja = (id) => !!(S.env[ap.id] || {})[id], q = ap.quer || {}, l = rapido || acordado ? doAparelho(ap, ja, agora) : [];
    if (C && q.cobranca && (rapido || acordado)) l.push(deCobranca(C, ja, ap.valores, ap, aparelhos, agora));
    if (D && acordado) l.push(q.contas && deContas(D, ja, ap.valores), q.entradas && deEntradas(E, ja, ap.valores, ap.desde), ...(q.milhas ? deMilhas(D, ja) : []));
    return l.filter(Boolean).map((a) => ({ ap, a }));
  });
}

// ---------- execução ----------
const lerJson = (p) => { try { const s = fs.readFileSync(p, 'utf8'); return JSON.parse(s.slice(s.search(/[[{]/))); } catch { return null; } };
export async function principal({ rapido = false, cfg, senha, D, E, agora = Date.now() }) {
  if (!cfg || !cfg.push || !cfg.casaChave || !cfg.empresaToken) throw new Falha('falta a chave dos avisos na configuração');
  const N = nuvem(cfg), site = process.env.AVISOS_SITE || `https://${cfg.repo.split('/')[0]}.github.io/${cfg.repo.split('/')[1]}/`;
  const todos = ((await N.ler('avisos.enc.json', cfg.casaChave)).dados || {}).aparelhos || [];
  const ligados = todos.filter((a) => a.sub && (/^https:/.test(a.sub.endpoint) || process.env.AVISOS_API));
  if (!ligados.length) return 'nenhum celular ligado';
  let C = null, obs = '';
  if (senha) try { C = (await N.ler('cobranca.enc.json', senha)).dados; } catch (e) { obs = '; cobrança: ' + (e instanceof Falha ? e.message : 'sem resposta'); }
  const dia = new Date(agora).toISOString().slice(0, 10), velho = new Date(agora - 120 * DIA).toISOString().slice(0, 10);
  const ARQ = 'avisos-enviados.enc.json', vazio = () => ({ env: {}, fora: {}, ult: {} });
  // 1º marca como enviado, depois envia: se duas execuções rodarem juntas, só uma consegue marcar
  let pend = [], ultAntes = {};
  for (let k = 0; ; k++) {
    const { dados, sha } = await N.ler(ARQ, cfg.casaChave), S = { ...vazio(), ...(dados || {}) };
    const vivos = ligados.filter((a) => S.fora[a.id] !== marca(a.sub.endpoint));
    pend = montar({ aparelhos: vivos, S, D, E, C, rapido, agora });
    if (!pend.length) return `${vivos.length} celular(es), nada novo${obs}`;
    ultAntes = { ...S.ult };
    for (const { ap, a } of pend) { const m = S.env[ap.id] = S.env[ap.id] || {}; for (const id of a.ids) m[id] = dia; S.ult[ap.id] = agora; }
    for (const m of Object.values(S.env)) for (const id of Object.keys(m)) if (m[id] < velho) delete m[id];
    const st = await N.gravar(ARQ, S, sha, cfg.casaChave);
    if (st === 200 || st === 201) break;
    if ((st !== 409 && st !== 422) || k >= 4) throw new Falha('não consegui anotar os envios (' + st + ')');
  }
  const res = await Promise.all(pend.map(async (p) => ({ ...p, r: await enviar(p.ap, p.a, cfg.push, site) })));
  const ruins = res.filter((x) => !x.r.ok), rec = [...new Set(res.map((x) => x.r.recusado).filter(Boolean))]; let repetida = false;
  for (let k = 0; ruins.length && k < 5; k++) { // devolve o que não saiu, para tentar na próxima vez
    const { dados, sha } = await N.ler(ARQ, cfg.casaChave), S = { ...vazio(), ...(dados || {}) };
    for (const { ap, a, r } of ruins) { if (r.fora) S.fora[ap.id] = marca(ap.sub.endpoint); for (const id of a.ids) delete (S.env[ap.id] || {})[id]; if (!res.some((x) => x.ap.id === ap.id && x.r.ok)) S.ult[ap.id] = ultAntes[ap.id] || 0; }
    if (rec.length) { repetida = S.falha === dia; S.falha = dia; }
    const st = await N.gravar(ARQ, S, sha, cfg.casaChave);
    if (st === 200 || st === 201) break;
  }
  const n = (f) => res.filter(f).length;
  const frase = `${n((x) => x.r.ok)} enviado(s)` + (n((x) => x.r.fora) ? `, ${n((x) => x.r.fora)} para celular que saiu` : '') + (n((x) => !x.r.ok && !x.r.fora && !x.r.recusado) ? `, ${n((x) => !x.r.ok && !x.r.fora && !x.r.recusado)} sem resposta` : '') + obs;
  if (rec.length && !repetida) throw new Falha(frase + ', recusado: ' + rec.join(' / '));
  return frase + (rec.length ? ', recusado de novo: ' + rec.join(' / ') : '');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rapido = process.argv[2] === 'rapido';
  let cfg = null; const t = process.env.FIN_CONFIG;
  try { cfg = t ? JSON.parse(t.slice(t.indexOf('{'))) : lerJson(path.join(BASE, 'segredos', 'config.json')); } catch {}
  try {
    const D = rapido ? null : lerJson(path.join(BASE, 'dados', 'dados.json')), A = rapido ? null : lerJson(path.join(BASE, 'dados', 'avisos.json'));
    console.log('avisos: ' + await principal({ rapido, cfg, senha: process.env.APP_SENHA, D, E: A && A.entradas }) + (rapido || D ? '' : ' (sem os dados do dia)'));
  } catch (e) {
    // problema de configuração ou de assinatura dá falha visível; internet fora do ar só espera a próxima vez
    const grave = e instanceof Falha && /recusado|falta a chave|não abriu/.test(e.message);
    console.log('avisos: ' + (e instanceof Falha ? e.message : 'sem resposta agora'));
    if (grave) process.exitCode = 1;
  }
}
