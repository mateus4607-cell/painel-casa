// Lê dados/pluggy.json e gera app/dados.js (window.DADOS = {...}) para o painel
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { fileURLToPath } from 'node:url';
const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const _c = process.env.FIN_CONFIG || fs.readFileSync(path.join(BASE, 'segredos', 'config.json'), 'utf8');
const CFG = JSON.parse(_c.slice(_c.indexOf('{')));
const _s = fs.readFileSync(path.join(BASE, 'dados', 'pluggy.json'), 'utf8');
const raw = JSON.parse(_s.slice(_s.indexOf('{')));
const hoje = new Date();
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HOJE = ymd(hoje);
const MES = HOJE.slice(0, 7);
const r2 = (n) => Math.round(n * 100) / 100;

const BANCO = {
  nubank: { nome: 'Nubank', cor: '#7A0BC0' },
  mercadopago: { nome: 'Mercado Pago', cor: '#0077A8' },
  bradescard: { nome: 'Bradesco', cor: '#B0072A' },
  itau: { nome: 'Itaú', cor: '#EC7000' },
  inter: { nome: 'Inter', cor: '#D45F00' }
};
const CARTAO_NOME = (b, a) => {
  const n = a.name.toUpperCase();
  if (n.includes('AMAZON')) return { nome: 'Amazon Bradescard', cor: '#1F3A5F' };
  if (n.includes('SIGNATURE')) return { nome: 'Bradesco Visa Signature', cor: '#B0072A' };
  if (b === 'nubank') return { nome: 'Nubank', cor: '#7A0BC0' };
  if (b === 'inter') return { nome: 'Inter Gold', cor: '#D45F00' };
  if (b === 'mercadopago') return { nome: 'Mercado Pago', cor: '#0077A8' };
  if (b === 'itau') return { nome: 'Itaú Visa Platinum', cor: '#EC7000' };
  return { nome: a.name, cor: '#5F6670' };
};
const CAT = {
  'Groceries': 'Mercado', 'Eating out': 'Restaurante', 'Food delivery': 'iFood e delivery', 'Food and drinks': 'Comida',
  'Gas stations': 'Combustível', 'Taxi and ride-hailing': 'Uber e táxi', 'Transport': 'Transporte', 'Parking': 'Estacionamento',
  'Pharmacy': 'Farmácia', 'Health': 'Saúde', 'Shopping': 'Compras', 'Online shopping': 'Compras online', 'Clothing': 'Roupas',
  'Electronics': 'Eletrônicos', 'Electricity': 'Luz', 'Telecommunications': 'Internet e telefone', 'Water': 'Água', 'Rent': 'Aluguel',
  'Services': 'Serviços', 'Digital services': 'Assinaturas', 'Video streaming': 'Streaming', 'Music streaming': 'Streaming',
  'Travel': 'Viagem', 'Airport and airlines': 'Viagem', 'Accomodation': 'Hospedagem', 'Leisure': 'Lazer', 'Sports practice': 'Esporte e lazer',
  'Gambling': 'Apostas', 'Loans and financing': 'Empréstimos', 'Transfers': 'Pix e transferências', 'Transfer - PIX': 'Pix e transferências', 'Car rental': 'Aluguel de carro', 'Healthcare': 'Saúde',
  'Gyms and fitness centers': 'Academia', 'Donations': 'Doações', 'Transfer - Foreign Exchange': 'Câmbio', 'Tax on financial operations': 'IOF',
  'Transfer - Internal': 'Entre minhas contas',
  'Same person transfer': 'Entre minhas contas', 'Salary': 'Salário', 'Income': 'Entrada', 'Investments': 'Investimentos',
  'Entrepreneurial activities': 'Negócio', 'Office supplies': 'Material', 'Taxes': 'Impostos', 'Bank fees': 'Tarifas',
  'Credit card payment': 'Pagamento de fatura', 'Education': 'Educação', 'Pet supplies and vet': 'Pet', 'Vehicle maintenance': 'Carro',
  'Tolls and in vehicle payment': 'Pedágio', 'Insurance': 'Seguro', 'Houseware': 'Casa', 'Bookstore': 'Livros', 'Gaming': 'Jogos'
};
const cat = (c) => CAT[c] || (c ? c : 'Outros');

// Movimentações que são só dinheiro trocando de bolso (não contam como gasto nem entrada)
const ESPOSA = CFG.esposa ? new RegExp(CFG.esposa, 'i') : null;
const INTERNO = new RegExp((CFG.titular || 'x^') + '|' + /pagamento de fatura/.source + '|' + /dinheiro reservado|dinheiro retirado|pagamento recebido|banco bradesco s\.?a|banco ibi|nu pagamentos|pagamento efetuado\|banco ibi|resgate|aplica[cç][aã]o/.source, 'i');
const ehInterno = (t, conta) => t.category === 'Same person transfer' || t.category === 'Credit card payment' || INTERNO.test(t.description || '') ||
  (conta.type === 'CREDIT' && t.type === 'CREDIT');

const limpa = (s) => {
  let x = (s || '').split('|').pop().trim();
  x = x.replace(/^(compra no d[eé]bito( via nupay)?|transfer[eê]ncia (enviada|recebida)( pelo pix)?|pix (enviado|recebido)\s*-?)\s*/i, '').trim() || (s || '').split('|')[0];
  x = x.replace(/\s+(S\.?A\.?|LTDA\.?|EIRELI|ME)\b.*$/i, '').replace(/\s{2,}/g, ' ');
  x = x.replace(/\s*\d{1,2}\/\d{1,2}\s*$/, '');
  return x.toLowerCase().replace(/(^|\s|\*)([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).slice(0, 42);
};

// ---------- normaliza ----------
const contas = [];
const tx = [];
for (const b of raw.bancos) {
  const a = b.conta;
  const info = a.type === 'CREDIT' ? CARTAO_NOME(b.banco, a) : BANCO[b.banco];
  const conta = { id: a.id, banco: b.banco, tipo: a.type, nome: info.nome, cor: info.cor, saldo: a.balance, credit: a.creditData || null, guardado: (a.bankData && a.bankData.reservedBalances) || [], faturas: b.faturas || [],
    bancoEm: a.updatedAt ? new Date(a.updatedAt).toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T') : null }; // quando o banco mandou os dados pela última vez
  contas.push(conta);
  for (const t of b.transacoes || []) {
    const d = (t.creditCardMetadata && t.creditCardMetadata.purchaseDate && t.creditCardMetadata.installmentNumber > 1 ? t.date : t.date).slice(0, 10);
    // compra devolvida que o banco ainda lista como parcela futura
    if ((CFG.comprasDevolvidas || []).some((x) => x.cartao === conta.nome && d >= x.desde && new RegExp(x.desc, 'i').test(t.description || ''))) continue;
    const valor = conta.tipo === 'CREDIT' ? -t.amount : t.amount;
    tx.push({
      id: t.id, conta: conta.id, banco: b.banco, contaTipo: conta.tipo, contaNome: conta.nome, cor: conta.cor,
      data: d, valor: r2(valor), desc: t.description, titulo: limpa(t.description), catRaw: t.category,
      cat: ESPOSA && ESPOSA.test(t.description || '') && conta.tipo === 'BANK' ? (valor > 0 ? 'Salário da esposa' : 'Para a esposa') : cat(t.category),
      interno: ehInterno(t, conta), pendente: t.status === 'PENDING', criado: t.createdAt,
      parc: t.creditCardMetadata && t.creditCardMetadata.totalInstallments > 1 ? { n: t.creditCardMetadata.installmentNumber, tot: t.creditCardMetadata.totalInstallments, compra: (t.creditCardMetadata.purchaseDate || '').slice(0, 10), fatura: t.creditCardMetadata.billPostDate } : null
    });
  }
}

// ---------- mês atual ----------
const doMes = tx.filter((t) => t.data.startsWith(MES) && t.data <= HOJE && !t.interno);
const entrou = doMes.filter((t) => t.valor > 0).reduce((s, t) => s + t.valor, 0);
const saiu = -doMes.filter((t) => t.valor < 0).reduce((s, t) => s + t.valor, 0);
const mesAnt = (() => { const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1); return ymd(d).slice(0, 7); })();
const diaHoje = HOJE.slice(8);
const doAnt = tx.filter((t) => t.data.startsWith(mesAnt) && t.data.slice(8) <= diaHoje && !t.interno);
const saiuAnt = -doAnt.filter((t) => t.valor < 0).reduce((s, t) => s + t.valor, 0);
const porCat = {};
for (const t of doMes) if (t.valor < 0) porCat[t.cat] = (porCat[t.cat] || 0) - t.valor;

// ---------- feed ----------
const feed = tx.filter((t) => t.data <= HOJE && !(t.parc && t.parc.n > 1))
  .sort((a, b) => (b.data + (b.criado || '')).localeCompare(a.data + (a.criado || '')))
  .slice(0, 40)
  .map((t) => ({
    titulo: t.titulo, cat: t.cat, valor: t.valor, data: t.data, cor: t.cor, interno: t.interno,
    resumo: `${t.cat} · ${t.contaTipo === 'CREDIT' ? 'cartão ' + t.contaNome : (/pix/i.test(t.desc) ? 'Pix · ' : 'conta ') + t.contaNome}${t.parc ? ' · ' + t.parc.tot + 'x' : ''}`
  }));

// ---------- faturas ----------
const addMes = (s, n) => { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1 + n, d); return ymd(x); };
const diaTipico = (arr) => { const d = arr.filter(Boolean).slice(-3).map((s) => +s.slice(8, 10)); if (!d.length) return null; d.sort((a, b) => a - b); return d[Math.floor(d.length / 2)]; };
const comDia = (ym, dia) => { const [y, m] = ym.split('-').map(Number); const ult = new Date(y, m, 0).getDate(); return `${ym}-${String(Math.min(dia, ult)).padStart(2, '0')}`; };
const cartoes = contas.filter((c) => c.tipo === 'CREDIT').map((c) => {
  const fs_ = [...c.faturas].map((f) => ({ venc: f.dueDate.slice(0, 10), fecha: (f.billClosingDate || '').slice(0, 10) || null, total: f.totalAmount }))
    .sort((a, b) => a.venc.localeCompare(b.venc));
  const ult = fs_[fs_.length - 1];
  const diaFecha = diaTipico(fs_.map((f) => f.fecha));
  const diaVence = diaTipico(fs_.map((f) => f.venc));
  const compras = tx.filter((t) => t.conta === c.id && t.valor < 0);
  // fatura fechada ainda a pagar
  let fechada = ult && ult.venc >= HOJE ? { valor: r2(ult.total), venc: ult.venc, fecha: ult.fecha } : null;
  // já paga antes do vencimento? (pagamentos no cartão depois do fechamento)
  if (fechada) { const pg = tx.filter((t) => t.conta === c.id && t.valor > 0 && (!fechada.fecha || t.data > fechada.fecha)).reduce((s2, t) => s2 + t.valor, 0); if (pg >= fechada.valor * 0.95) fechada = null; }
  // fatura aberta: tudo comprado depois do último fechamento, até o próximo fechamento
  let aberta = null;
  if (ult && ult.fecha && diaFecha) {
    const proxFecha = comDia(addMes(ult.fecha.slice(0, 8) + '01', 1).slice(0, 7), diaFecha);
    const proxVence = diaVence ? (() => { let v = comDia(proxFecha.slice(0, 7), diaVence); if (v <= proxFecha) v = comDia(addMes(proxFecha.slice(0, 8) + '01', 1).slice(0, 7), diaVence); return v; })() : null;
    const noPeriodo = compras.filter((t) => t.data > ult.fecha && t.data <= proxFecha);
    let valor = noPeriodo.reduce((s, t) => s - t.valor, 0);
    // parcelas de compras antigas que ainda vão cair nesta fatura
    const gk = (t) => [t.parc.compra || '', t.parc.tot, Math.round(Math.abs(t.valor)), t.titulo.slice(0, 12)].join('|');
    const jaTem = new Set(noPeriodo.filter((t) => t.parc).map(gk));
    const gs = {};
    for (const t of compras.filter((t) => t.parc)) (gs[gk(t)] = gs[gk(t)] || []).push(t);
    for (const [k, g] of Object.entries(gs)) {
      if (jaTem.has(k) || !g.some((t) => t.data > proxFecha)) continue;
      const ate = g.filter((t) => t.data <= ult.fecha);
      const maxN = ate.length ? Math.max(...ate.map((t) => t.parc.n)) : 0;
      if (maxN > 0 && maxN < g[0].parc.tot) valor += Math.abs(g[0].valor);
    }
    aberta = { valor: r2(valor), fecha: proxFecha, venc: proxVence };
    // alguns bancos (Bradescard) param de enviar as compras recentes: se o cartão não tem parcela futura
    // e o banco diz que está usando mais do que a soma das compras, vale o número do banco
    const temFuturas = compras.some((t) => t.parc && t.data > proxFecha) || Object.keys(gs).some((k) => !jaTem.has(k) && gs[k].some((t) => t.data > proxFecha));
    const usadoBanco = r2(c.saldo - (fechada ? fechada.valor : 0));
    if ((CFG.cartaoPeloBanco || []).includes(c.nome)) { aberta.somaCompras = aberta.valor; aberta.valor = usadoBanco; aberta.peloBanco = true; }
    else if (!temFuturas && usadoBanco > aberta.valor + 1) aberta.usadoBanco = usadoBanco; // só avisa
    // valor informado pelo usuário para a fatura aberta: vale até ela fechar, somando compras novas
    const aj = (CFG.ajustesFatura || []).find((a) => a.cartao === c.nome && a.venc === aberta.venc);
    if (aj) { aberta.valor = r2(aj.informado + (aberta.valor - aj.calculado)); aberta.ajustado = true; }
    // a fatura já fechou, mas o banco ainda não mandou: vira "fechada" (valor informado pelo usuário ou estimado)
    // e as compras depois do fechamento vão para a próxima fatura
    if (!fechada && aberta.fecha <= HOJE && aberta.venc && aberta.venc >= HOJE) {
      const inf = (CFG.faturasInformadas || []).find((a) => a.cartao === c.nome && a.venc === aberta.venc);
      fechada = { valor: r2(inf ? inf.valor : aberta.valor), venc: aberta.venc, fecha: aberta.fecha, informada: !!inf, estimada: !inf };
      const pg = tx.filter((t) => t.conta === c.id && t.valor > 0 && t.data > fechada.fecha).reduce((s2, t) => s2 + t.valor, 0);
      const f2 = comDia(addMes(aberta.fecha.slice(0, 8) + '01', 1).slice(0, 7), diaFecha);
      const v2 = diaVence ? comDia(addMes(aberta.venc.slice(0, 8) + '01', 1).slice(0, 7), diaVence) : null;
      const pb = (CFG.cartaoPeloBanco || []).includes(c.nome);
      const novas = compras.filter((t) => t.data > aberta.fecha && t.data <= f2).reduce((s2, t) => s2 - t.valor, 0);
      aberta = { valor: r2(pb ? Math.max(0, c.saldo - fechada.valor) : novas), fecha: f2, venc: v2, peloBanco: pb || undefined };
      if (pg >= fechada.valor * 0.95) fechada = null;
    }
  }
  const lim = c.credit ? c.credit.creditLimit : 0;
  const melhorDia = diaFecha ? (diaFecha % 31) + 1 : null;
  const prox = fechada || aberta || {};
  return {
    id: c.id, nome: c.nome, cor: c.cor, banco: c.banco, limite: lim, usado: r2(c.saldo), minimo: c.credit ? c.credit.minimumPayment : null,
    fechada, aberta, diaFecha, diaVence, melhorDia,
    // valor = a próxima fatura a pagar (a fechada, se houver); a aberta que vem depois fica em `seguinte`
    valor: r2(prox.valor || 0), seguinte: fechada && aberta ? aberta.valor : 0, venc: prox.venc || null, estado: fechada ? 'fechada' : 'aberta',
    historico: fs_.slice(-6), bancoEm: c.bancoEm
  };
}).filter((c) => c.limite > 0 && (c.usado > 0 || c.valor > 0));

// ---------- parcelas ----------
const grupos = {};
for (const t of tx.filter((t) => t.parc)) {
  const k = [t.conta, t.parc.compra || '', t.parc.tot, Math.round(Math.abs(t.valor)), t.titulo.slice(0, 12)].join('|');
  (grupos[k] = grupos[k] || []).push(t);
}
// parcela que não tem cobrança futura nem veio nos últimos 45 dias foi quitada ou antecipada: sai da lista
const LIMITE_PARC = ymd(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 45));
const parcelas = Object.values(grupos).filter((g) => !/antecipa/i.test(g[0].desc || '') && g.some((t) => t.data >= LIMITE_PARC)).map((g) => {
  const posted = g.filter((t) => t.data <= HOJE);
  const fut = g.filter((t) => t.data > HOJE);
  const tot = g[0].parc.tot;
  // parcelas antecipadas aparecem com outra descrição ("ANTECIPACAO PARCELA") — contam como pagas
  const antecip = tx.filter((t) => t.parc && t.conta === g[0].conta && t.parc.tot === tot && /antecipa/i.test(t.desc || '') && Math.abs(Math.abs(t.valor) - Math.abs(g[0].valor)) < 0.1);
  const ns = [...posted, ...antecip].map((t) => t.parc.n);
  const atual = ns.length ? Math.max(...ns) : Math.min(...fut.map((t) => t.parc.n)) - 1;
  const faltam = Math.max(0, tot - atual);
  const mensal = Math.abs(g[0].valor);
  const fim = fut.length ? fut.map((t) => t.data).sort().pop().slice(0, 7) : addMes(HOJE.slice(0, 8) + '01', faltam).slice(0, 7);
  const ap = (CFG.apelidosParcela || []).find((a) => a.cartao === g[0].contaNome && a.valor === r2(mensal) && a.tot === tot);
  return { item: ap ? ap.nome : g[0].titulo, cartao: g[0].contaNome, cor: g[0].cor, n: atual, tot, faltam, mensal: r2(mensal), restante: r2(mensal * faltam), fim, compra: g[0].parc.compra };
}).filter((p) => p.faltam > 0).sort((a, b) => b.restante - a.restante);

// ---------- metas do mês ----------
const grupoMeta = (t) => {
  const d = t.desc || '';
  if (/singularloj/i.test(d)) return null; // loja que o banco classifica como restaurante
  if (/spotify|youtube|amazonprime|melimais|ifood club|wellhub|cartao de todos|anthropic|apple\.com|netflix|claro celular/i.test(d)) return 'assinaturas';
  if (/posto|shell|99 ?ride|uber|\*99|^pop \d|rede n brasil|^progresso +ju/i.test(d) || ['Combustível', 'Uber e táxi', 'Transporte', 'Estacionamento', 'Pedágio'].includes(t.cat)) return 'transporte';
  if (/tauste|fort atac|assai|irmaos boa|\bmaxi\b|supermercad|mercado veneza|rede market|quitanda|coopercica/i.test(d)) return 'mercado';
  if (/^ifd|ifood|burger/i.test(d) || ['Restaurante', 'Comida', 'iFood e delivery'].includes(t.cat)) return 'restaurante';
  if (t.cat === 'Mercado' && !/jeep|mercado\*|mercado ?livre/i.test(d)) return 'mercado';
  return null;
};
const metas = CFG.metas ? (() => {
  const gasto = (id, lista) => lista.filter((t) => t.valor < 0 && grupoMeta(t) === id);
  const ant = tx.filter((t) => t.data.startsWith(mesAnt) && !t.interno);
  const soma = (l) => r2(l.reduce((s, t) => s - t.valor, 0));
  return {
    inicio: CFG.metas.inicio,
    grupos: CFG.metas.grupos.map((g) => { const l = gasto(g.id, doMes); return { ...g, gasto: soma(l), ant: soma(gasto(g.id, ant)),
      itens: l.sort((a, b) => b.data.localeCompare(a.data)).slice(0, 8).map((t) => ({ titulo: t.titulo, valor: r2(-t.valor), data: t.data })) }; }),
    novas: Object.values(grupos).map((g) => g[0]).filter((t) => t.parc.compra.startsWith(MES) && !/antecipa/i.test(t.desc || '')).map((t) => ({ titulo: t.titulo, valor: r2(Math.abs(t.valor)), tot: t.parc.tot })),
    semNovasAte: CFG.metas.semNovasAte, reserva: CFG.metas.reserva
  };
})() : null;

// ---------- custos fixos ----------
const FIXOS = CFG.fixos.map((f) => ({ ...f, re: new RegExp(f.re, 'i') }));
const fixos = FIXOS.map((f) => {
  const ps = tx.filter((t) => f.re.test(t.desc || '') && t.valor < 0 && t.contaTipo === 'BANK').sort((a, b) => a.data.localeCompare(b.data));
  const ult = ps[ps.length - 1];
  const media = ps.slice(-3).reduce((s, t) => s - t.valor, 0) / Math.max(1, ps.slice(-3).length);
  const dias = ps.slice(-3).map((t) => +t.data.slice(8));
  const dia = dias.length ? Math.round(dias.reduce((a, b) => a + b, 0) / dias.length) : null;
  const pagoMes = ps.find((t) => t.data.startsWith(MES));
  const prox = pagoMes ? addMes(MES + '-' + String(dia).padStart(2, '0'), 1) : MES + '-' + String(dia).padStart(2, '0');
  if (f.fixo) return { nome: f.nome, quem: f.quem, valor: f.fixo, media: f.fixo, dia, pago: !!pagoMes, pagoEm: pagoMes ? pagoMes.data : null, prox, conta: ult ? ult.contaNome : 'Nubank', vezes: ps.length };
  const o = { nome: f.nome, quem: f.quem, valor: r2(pagoMes ? -pagoMes.valor : (ult ? -ult.valor : 0)), media: r2(media), dia, pago: !!pagoMes, pagoEm: pagoMes ? pagoMes.data : null, prox, conta: ult ? ult.contaNome : 'Nubank', vezes: ps.length };
  // conta real que chegou por e-mail (CPFL)
  const cr = f.nome === 'Luz' && CFG.luz;
  if (cr && !ps.some((t) => Math.abs(-t.valor - cr.valor) < 0.5 && t.data >= addMes(cr.venc, -1))) {
    o.chegou = { valor: cr.valor, venc: cr.venc, ref: cr.ref };
    o.prox = cr.venc; o.proxValor = cr.valor;
  }
  return o;
});

// ---------- empréstimos recorrentes ----------
const EMP = (CFG.emprestimos || []).map((e) => ({ ...e, re: new RegExp(e.re, 'i') }));
const emprestimos = EMP.map((e) => {
  const ps = tx.filter((t) => e.re.test(t.desc || '') && t.valor < 0).sort((a, b) => a.data.localeCompare(b.data));
  if (ps.length < 2) return null;
  const ult = ps[ps.length - 1];
  const pagoMes = ps.find((t) => t.data.startsWith(MES));
  const prox = addMes(ult.data, 1);
  return { nome: e.nome, valor: r2(-ult.valor), pago: !!pagoMes, prox: pagoMes ? prox : (ult.data.startsWith(MES) ? prox : MES + ult.data.slice(7)), vezes: ps.length };
}).filter(Boolean);

// ---------- empréstimos do Open Finance (parcelas oficiais) ----------
const diaDe = (s) => +String(s).slice(8, 10);
for (const l of raw.emprestimos || []) {
  const ins = l.installments || {};
  if (!ins.totalNumberOfInstallments || !(l.totalRemainingAmount > 0)) continue; // ignora cheque especial/limites
  const rel = (l.payments && l.payments.releases) || [];
  const pagoMes = rel.find((x) => (x.paidDate || '').startsWith(MES));
  const dia = diaDe(l.firstInstallmentDueDate || l.dueDate);
  const vencMes = comDia(MES, dia);
  const prox = pagoMes ? comDia(addMes(MES + '-01', 1).slice(0, 7), dia) : vencMes;
  const taxa = (l.interestRates || []).find((r) => r.taxType === 'EFFECTIVE') || (l.interestRates || [])[0];
  const nome = l.productName && /pessoal/i.test(l.productName) ? `Empréstimo pessoal ${BANCO[l.banco] ? BANCO[l.banco].nome : l.banco}` : (l.productName || 'Empréstimo');
  // tira o equivalente achado por descrição (mesmo empréstimo)
  for (let i = emprestimos.length - 1; i >= 0; i--) if (emprestimos[i].nome.includes(BANCO[l.banco] ? BANCO[l.banco].nome : '§')) emprestimos.splice(i, 1);
  emprestimos.push({
    nome, valor: r2(l.nextInstallmentAmount || (rel.length ? rel[rel.length - 1].paidAmount : 0)), valorPago: pagoMes ? r2(pagoMes.paidAmount) : null, pago: !!pagoMes, pagoEm: pagoMes ? pagoMes.paidDate.slice(0, 10) : null, vencMes, prox,
    oficial: true, pagas: ins.paidInstallments, total: ins.totalNumberOfInstallments, faltam: ins.dueInstallments ?? (ins.totalNumberOfInstallments - ins.paidInstallments),
    contratado: l.contractAmount, quitarHoje: l.payments && l.payments.contractOutstandingBalance != null ? r2(l.payments.contractOutstandingBalance) : null,
    restante: r2(l.totalRemainingAmount), fim: (l.dueDate || '').slice(0, 10),
    jurosMes: taxa ? r2((Math.pow(1 + taxa.preFixedRate, 1 / 12) - 1) * 100) : null
  });
}
for (const e of emprestimos) if (!e.vencMes) { e.vencMes = e.pago ? null : e.prox; }

// ---------- dinheiro guardado (cofrinhos/caixinhas) ----------
const guardado = contas.filter((c) => c.tipo === 'BANK').flatMap((c) => c.guardado.map((g) => {
  const a = (g.availableAmounts || [])[0] || {}; const rm = a.remuneration || {};
  return { banco: c.nome, cor: c.cor, nome: g.name, valor: r2(a.amount || 0), rende: rm.postFixedIndexerPercentage ? `${Math.round(rm.postFixedIndexerPercentage * 100)}% do ${rm.indexer || 'CDI'}` : '' };
})).filter((g) => g.valor > 0).sort((a, b) => b.valor - a.valor);

// ---------- salários (regras 2026: INSS progressivo, IRRF com isenção até R$ 5.000) ----------
const INSS_FAIXAS = [[1621.00, 0.075], [2902.84, 0.09], [4354.27, 0.12], [8475.55, 0.14]];
const inss = (b) => { let t = 0, ant = 0; for (const [lim, al] of INSS_FAIXAS) { if (b > ant) t += (Math.min(b, lim) - ant) * al; ant = lim; } return r2(t); };
const irrf = (b, ins) => {
  const base = b - Math.max(ins, 607.20);
  const F = [[2428.80, 0, 0], [2826.65, 0.075, 182.16], [3751.05, 0.15, 394.16], [4664.68, 0.225, 675.49], [Infinity, 0.275, 908.73]];
  const [, al, ded] = F.find(([lim]) => base <= lim);
  let ir = Math.max(0, base * al - ded);
  if (b <= 5000) ir = 0; else if (b <= 7350) ir = Math.max(0, ir - (978.62 - 0.133145 * b));
  return r2(ir);
};
const ehUtil = (d) => d.getDay() !== 0 && d.getDay() !== 6;
const quintoUtil = (ym) => { const [y, m] = ym.split('-').map(Number); let n = 0; for (let d = 1; d <= 31; d++) { const x = new Date(y, m - 1, d); if (ehUtil(x) && ++n === 5) return ymd(x); } };
const uteisAntes = (s) => { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d); while (!ehUtil(x)) x.setDate(x.getDate() - 1); return ymd(x); };
const salarios = (CFG.salarios || []).map((p) => {
  const vInss = inss(p.bruto), vIr = irrf(p.bruto, vInss);
  const outros = (p.descontos || []).reduce((a, d) => a + d.valor, 0);
  const liquido = r2(p.bruto - vInss - vIr - outros);
  const re = new RegExp(p.re, 'i');
  const recebidos = tx.filter((t) => t.valor > 0 && t.contaTipo === 'BANK' && re.test(t.desc || '')).sort((a, b) => a.data.localeCompare(b.data));
  const noMes = r2(recebidos.filter((t) => t.data.startsWith(MES)).reduce((a, t) => a + t.valor, 0));
  const ad = p.adiantamento ? r2(p.bruto * p.adiantamento.pct) : 0;
  const prox = [];
  for (const k of [0, 1]) {
    const ym = addMes(MES + '-01', k).slice(0, 7);
    if (p.adiantamento) prox.push({ nome: 'Adiantamento', data: uteisAntes(`${ym}-${String(p.adiantamento.dia).padStart(2, '0')}`), valor: ad });
    prox.push({ nome: p.adiantamento ? 'Saldo do salário' : 'Salário', data: quintoUtil(ym), valor: r2(liquido - ad) });
  }
  // 13º: 1ª parcela até 30/11 (metade do bruto), 2ª até 20/12 (resto, já com INSS e IR)
  const ano = HOJE.slice(0, 4);
  if (HOJE <= `${ano}-12-20`) {
    const ir13 = irrf(p.bruto, vInss);
    prox.push({ nome: '13º · 2ª parcela', data: uteisAntes(`${ano}-12-20`), valor: r2(p.bruto / 2 - vInss - ir13), estimado: true });
  }
  return {
    quem: p.quem, conta: p.conta, bruto: p.bruto, liquido,
    descontos: [{ nome: 'INSS', valor: vInss }, { nome: 'Imposto de renda', valor: vIr }, ...(p.descontos || [])],
    adiantamento: p.adiantamento ? { dia: p.adiantamento.dia, valor: ad } : null,
    recebidoMes: noMes,
    ultimos: recebidos.slice(-4).map((t) => ({ data: t.data, valor: t.valor })),
    prox: prox.filter((x) => x.data >= HOJE).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 4)
  };
});

// ---------- vencimentos ----------
const venc = [
  ...fixos.filter((f) => f.dia).map((f) => ({ nome: f.nome, tipo: 'Custo fixo · ' + f.quem, valor: f.proxValor ?? (f.pago ? f.media : f.valor), data: f.prox, cor: '#2F5BFF', pago: false })),
  ...cartoes.flatMap((c) => [
    c.fechada && c.fechada.valor > 0 ? { nome: 'Fatura ' + c.nome, tipo: 'Fatura fechada · a pagar', valor: c.fechada.valor, data: c.fechada.venc, cor: c.cor } : null,
    c.aberta && c.aberta.valor > 0 && c.aberta.venc ? { nome: 'Fatura ' + c.nome, tipo: `Fatura aberta · fecha dia ${c.diaFecha} · ainda somando`, valor: c.aberta.valor, data: c.aberta.venc, cor: c.cor } : null
  ].filter(Boolean)),
  ...emprestimos.map((e) => ({ nome: e.nome, tipo: 'Empréstimo', valor: e.valor, data: e.prox, cor: '#5F6670' }))
].filter((v) => v.data >= HOJE).sort((a, b) => a.data.localeCompare(b.data));
// repete empréstimos/fixos do mês seguinte que caem antes da última conta da lista
{ const lim = venc.length ? venc[venc.length - 1].data : HOJE;
  for (const v of [...venc]) if (v.tipo === 'Empréstimo' || v.tipo.startsWith('Custo fixo')) { const n = addMes(v.data, 1); if (n <= lim && !venc.some((x) => x.nome === v.nome && x.data === n)) venc.push({ ...v, data: n, valor: v.tipo.startsWith('Custo fixo') ? (fixos.find((f) => f.nome === v.nome) || {}).media || v.valor : v.valor }); }
  venc.sort((a, b) => a.data.localeCompare(b.data)); }

// ---------- pagamentos do mês: quanto tem para pagar e quanto falta ----------
const fimMes = comDia(MES, 31);
const itensPag = [];
for (const c of cartoes) {
  const conta = contas.find((x) => x.id === c.id);
  const pagtos = tx.filter((t) => t.conta === c.id && t.valor > 0); // pagamentos de fatura entram como crédito no cartão
  for (const f of c.historico.filter((f) => f.venc.startsWith(MES))) {
    const pagoV = pagtos.filter((t) => (!f.fecha || t.data > f.fecha) && t.data <= (() => { const [y, m, d] = f.venc.split('-').map(Number); return ymd(new Date(y, m - 1, d + 6)); })()).reduce((s2, t) => s2 + t.valor, 0);
    const pago = f.venc < HOJE ? true : pagoV >= f.total * 0.95;
    itensPag.push({ nome: 'Fatura ' + c.nome, tipo: 'cartão', cor: c.cor, valor: r2(f.total), venc: f.venc, pago });
  }
  if (c.fechada && (c.fechada.estimada || c.fechada.informada) && c.fechada.venc <= fimMes && !c.historico.some((f) => f.venc === c.fechada.venc)) itensPag.push({ nome: 'Fatura ' + c.nome, tipo: 'cartão', cor: c.cor, valor: c.fechada.valor, venc: c.fechada.venc, pago: false });
  if (c.aberta && c.aberta.venc && c.aberta.venc <= fimMes && !c.historico.some((f) => f.venc === c.aberta.venc)) itensPag.push({ nome: 'Fatura ' + c.nome, tipo: 'cartão', cor: c.cor, valor: c.aberta.valor, venc: c.aberta.venc, pago: false });
}
for (const f of fixos) {
  if (f.pago) itensPag.push({ nome: f.nome, tipo: 'fixo', cor: '#2F5BFF', valor: f.valor, venc: f.pagoEm, pago: true });
  else if (f.prox && f.prox <= fimMes) itensPag.push({ nome: f.nome, tipo: 'fixo', cor: '#2F5BFF', valor: f.proxValor ?? f.media, venc: f.prox, pago: false });
}
for (const e of emprestimos) {
  if (e.pago) itensPag.push({ nome: e.nome, tipo: 'empréstimo', cor: '#5F6670', valor: e.valorPago ?? e.valor, venc: e.pagoEm || e.vencMes || MES + '-01', pago: true });
  else if (e.prox && e.prox <= fimMes) itensPag.push({ nome: e.nome, tipo: 'empréstimo', cor: '#5F6670', valor: e.valor, venc: e.prox, pago: false });
}
itensPag.sort((a, b) => (a.pago - b.pago) || a.venc.localeCompare(b.venc));
const totPag = itensPag.reduce((s2, i) => s2 + i.valor, 0), jaPago = itensPag.filter((i) => i.pago).reduce((s2, i) => s2 + i.valor, 0);
const aReceber = salarios.flatMap((p) => p.prox).filter((x) => x.data <= fimMes).reduce((s2, x) => s2 + x.valor, 0);
const pagamentos = { mes: MES, itens: itensPag, total: r2(totPag), pago: r2(jaPago), falta: r2(totPag - jaPago), aReceber: r2(aReceber) };

// extrato da empresa (Inter PJ, importado pelo PC): env EMPRESA_DADOS (gzip+base64) ou segredos/empresa.json
let empresa = null;
try {
  if (process.env.EMPRESA_DADOS) empresa = JSON.parse((await import('node:zlib')).gunzipSync(Buffer.from(process.env.EMPRESA_DADOS.trim(), 'base64')).toString('utf8'));
  else { const f = path.join(BASE, 'segredos', 'empresa.json'); if (fs.existsSync(f)) empresa = JSON.parse(fs.readFileSync(f, 'utf8')); }
} catch (e) { console.error('empresa: ' + e.message); }

const saldoContas = contas.filter((c) => c.tipo === 'BANK').map((c) => ({ nome: c.nome, cor: c.cor, saldo: c.saldo }));

// entradas combinadas que não são salário (ex.: lista de presentes): somem quando o dinheiro cai na conta
// (ou 10 dias depois da data); se atrasar, continuam previstas para hoje
const entradas = (CFG.entradasPrevistas || []).filter((e) => {
  const [y, m, d] = e.data.split('-').map(Number), de = ymd(new Date(y, m - 1, d - 3)), ate = ymd(new Date(y, m - 1, d + 10));
  return HOJE <= ate && !tx.some((t) => t.contaTipo === 'BANK' && !t.interno && t.data >= de && t.data <= HOJE && t.valor >= e.valor * 0.9 && t.valor <= e.valor * 1.02);
}).map((e) => ({ nome: e.nome, valor: e.valor, data: e.data < HOJE ? HOJE : e.data }));

// dinheiro que entrou nos últimos dias, só para os avisos do celular (dados/avisos.json não vai para o site)
const DE_ENTRADA = ymd(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 5));
const nomeEntrada = (t) => {
  if (/^sal[aá]rio/i.test(t.desc || '')) return 'Salário';
  const e = (CFG.entradasPrevistas || []).find((x) => t.valor >= x.valor * 0.9 && t.valor <= x.valor * 1.02 && Math.abs(new Date(t.data) - new Date(x.data)) <= 10 * 864e5);
  if (e) return e.nome.split(' · ')[0];
  const n = t.titulo.split(' ').slice(0, ESPOSA && ESPOSA.test(t.desc || '') ? 1 : 2).join(' ');
  return /transfer|pix/i.test(t.desc || '') ? 'Pix de ' + n : t.titulo;
};
const iguais = {};
const entrouAgora = tx.filter((t) => t.contaTipo === 'BANK' && !t.interno && t.cat !== 'Entre minhas contas' && t.valor >= 10 && t.data >= DE_ENTRADA && t.data <= HOJE)
  .sort((a, b) => (a.criado || '').localeCompare(b.criado || '')).map((t) => { const k = [t.banco, t.data, t.valor, t.titulo].join('|'); iguais[k] = (iguais[k] || 0) + 1; return { id: k + (iguais[k] > 1 ? '|' + iguais[k] : ''), nome: nomeEntrada(t), valor: t.valor, conta: t.contaNome, em: t.criado || null }; });
fs.writeFileSync(path.join(BASE, 'dados', 'avisos.json'), JSON.stringify({ entradas: entrouAgora }), 'utf8');

// milhas: valor de mil milhas (média de 7 dias), promoções abertas que servem para os cartões da casa e guia de uso
const milhas = { precos: [], promos: [], guia: (CFG.milhas || {}).guia || [] };
try {
  const M = JSON.parse(fs.readFileSync(path.join(BASE, 'dados', 'milhas.json'), 'utf8')), origens = (CFG.milhas || {}).origens;
  const NOME = { 'LATAM Pass': 'LATAM', Smiles: 'Smiles', 'Azul Fidelidade': 'Azul', Livelo: 'Livelo' };
  const noDia = (s, d) => { let v = s[0][1]; for (const [k, x] of s) if (k <= d) v = x; return v; };
  const vendas = M.promos.filter((p) => p.tipo === 'compra' && p.milheiro && NOME[p.programa] && M.precos[p.programa]);
  milhas.em = M.em;
  milhas.precos = Object.keys(NOME).filter((k) => M.precos[k]).map((k) => {
    const u = M.precos[k].slice(-7), menor = vendas.filter((p) => p.programa === k).sort((a, b) => a.milheiro - b.milheiro)[0];
    return { nome: NOME[k], valor: r2(u.reduce((s, x) => s + x[1], 0) / u.length), menor: menor ? { valor: menor.milheiro, data: menor.data } : null };
  });
  milhas.vendas = { total: vendas.length, abaixo: vendas.filter((p) => p.milheiro < noDia(M.precos[p.programa], p.data)).length, desde: M.promos.map((p) => p.data).sort()[0] };
  milhas.promos = M.promos.filter((p) => p.ate >= HOJE && NOME[p.programa] && (p.tipo === 'compra' || !origens || origens.includes(p.de)))
    .map((p) => ({ programa: NOME[p.programa], tipo: p.tipo, bonus: p.bonus, milheiro: p.milheiro, ate: p.ate, titulo: p.titulo, url: p.url }));
} catch (e) {}

const DADOS = {
  atualizado: raw.geradoEm, hoje: HOJE, salarios,
  titular: CFG.titular || null, esposa: CFG.esposa || null, repo: CFG.repo || null,
  sync: CFG.empresaToken && CFG.repo ? { repo: CFG.repo, token: CFG.empresaToken, chave: CFG.casaChave || null } : null,
  push: CFG.push ? CFG.push.publica : null, // metade pública da chave dos avisos
  mes: { entrou: r2(entrou), saiu: r2(saiu), saiuAnt: r2(saiuAnt), qEnt: doMes.filter((t) => t.valor > 0).length, qSai: doMes.filter((t) => t.valor < 0).length,
    cats: Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ cat: k, valor: r2(v) })) },
  entradas, feed, cartoes, parcelas, fixos, emprestimos, venc, saldoContas, guardado, pagamentos, empresa, metas, casa: CFG.casa || null, milhas
};
fs.mkdirSync(path.join(BASE, 'app'), { recursive: true });
fs.writeFileSync(path.join(BASE, 'app', 'dados.js'), 'window.DADOS=' + JSON.stringify(DADOS) + ';\n', 'utf8');
fs.writeFileSync(path.join(BASE, 'dados', 'dados.json'), JSON.stringify(DADOS), 'utf8');
console.log(`ok: mês ${MES} entrou ${r2(entrou)} saiu ${r2(saiu)} | feed ${feed.length} | cartões ${cartoes.length} | parcelas ${parcelas.length} | vencimentos ${venc.length}`);
