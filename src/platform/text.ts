/** Minúsculas e sem acento. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Palavras que aparecem em quase todo texto e não ajudam a distinguir um trecho de outro. */
const STOPWORDS = new Set(
  (
    'a o as os um uma uns umas de do da dos das em no na nos nas por para com sem sob sobre entre ate apos ' +
    'e ou mas que se como quando onde qual quais quanto quanta quantos quantas quem ' +
    'eu me meu minha meus minhas voce seu sua seus suas ele ela eles elas nos nosso nossa ' +
    'e ser sao foi era esta estao estar tem ter tenho temos ha havia pode posso podem poder devo deve devem ' +
    'isso isto esse essa este aquilo aquele aquela ja nao sim tambem muito mais menos so ao aos pelo pela pelos pelas ' +
    'la ai aqui agora entao porque pra pro dai faz fazer faco preciso precisa quero gostaria existe algum alguma'
  ).split(' '),
);

/** Reduz plurais ao singular e corta em seis letras: aproxima "reembolso", "reembolsos" e "reembolsar". */
function normalize(token: string): string {
  let t = token;
  if (t.length >= 4) {
    if (t.endsWith('oes') || t.endsWith('aes')) t = `${t.slice(0, -3)}ao`;
    else if (t.length >= 5 && t.endsWith('ais')) t = `${t.slice(0, -3)}al`;
    else if (t.length >= 5 && t.endsWith('eis')) t = `${t.slice(0, -3)}el`;
    else if (t.endsWith('ns')) t = `${t.slice(0, -2)}m`;
    // "meses", "valores", "vezes": o plural acrescenta "es" a uma consoante.
    else if (/[rzs]es$/.test(t)) t = t.slice(0, -2);
    // "dias", "prazos". Ficam de fora "país", "bônus" e afins, que não são plurais.
    else if (t.endsWith('s') && !/[iu]s$|ss$/.test(t)) t = t.slice(0, -1);
  }
  return t.slice(0, 6);
}

/** Termos de busca de um texto: sem acento, sem palavras vazias, normalizados. Números são mantidos. */
export function terms(text: string): string[] {
  const result: string[] = [];
  for (const token of fold(text).split(/[^a-z0-9]+/)) {
    if (!token || STOPWORDS.has(token)) continue;
    if (/^\d+$/.test(token)) result.push(token);
    else if (token.length >= 2) result.push(normalize(token));
  }
  return result;
}

/** Identificador de seção a partir do título: "Período de experiência" vira "periodo-de-experiencia". */
export function slug(text: string): string {
  return fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
