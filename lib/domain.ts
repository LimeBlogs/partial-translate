import domainKeywordsData from '../data/domain-keywords.json';
import type { DomainId } from './types';

export const DOMAIN_ECDICT_TAGS: Record<DomainId, string[]> =
  domainKeywordsData.ecdictTags as Record<DomainId, string[]>;

const DOMAIN_KEYWORDS: Record<Exclude<DomainId, 'general'>, Set<string>> = {
  tech: new Set(domainKeywordsData.keywords.tech),
  finance: new Set(domainKeywordsData.keywords.finance),
  medicine: new Set(domainKeywordsData.keywords.medicine),
  law: new Set(domainKeywordsData.keywords.law),
  science: new Set(domainKeywordsData.keywords.science),
};

export interface DomSignals {
  codeBlocks: number;
  mathNodes: number;
  hasCitationMeta: boolean;
}

export function collectDomSignals(doc: Document): DomSignals {
  const codeBlocks = doc.querySelectorAll('pre, code, .hljs, .prism, .highlight').length;
  const mathNodes = doc.querySelectorAll(
    '.katex, .MathJax, mjx-container, math, script[src*="mathjax"], script[src*="katex"]',
  ).length;
  const hasCitationMeta = Boolean(
    doc.querySelector('meta[name="citation_title"], meta[name="citation_doi"]'),
  );
  return { codeBlocks, mathNodes, hasCitationMeta };
}

export function classifyDomainFromTextAndSignals(
  sampleText: string,
  signals: DomSignals,
): DomainId {
  const scores: Record<Exclude<DomainId, 'general'>, number> = {
    tech: 0,
    finance: 0,
    medicine: 0,
    law: 0,
    science: 0,
  };

  if (signals.codeBlocks >= 6) {
    scores.tech += Math.min(28, 8 + signals.codeBlocks * 1.2);
  } else if (signals.codeBlocks >= 2) {
    scores.tech += 5;
  }

  if (signals.mathNodes >= 1) {
    scores.science += Math.min(30, 12 + signals.mathNodes * 2);
  }
  if (signals.hasCitationMeta) {
    scores.science += 10;
  }

  const tokens = sampleText.slice(0, 32000).toLowerCase().match(/[a-z]{2,}/g) ?? [];
  const totalTokens = Math.max(tokens.length, 1);

  const hits: Record<Exclude<DomainId, 'general'>, number> = {
    tech: 0,
    finance: 0,
    medicine: 0,
    law: 0,
    science: 0,
  };

  const uniqueHits: Record<Exclude<DomainId, 'general'>, Set<string>> = {
    tech: new Set(),
    finance: new Set(),
    medicine: new Set(),
    law: new Set(),
    science: new Set(),
  };

  for (const token of tokens) {
    for (const domain of Object.keys(DOMAIN_KEYWORDS) as Array<Exclude<DomainId, 'general'>>) {
      if (DOMAIN_KEYWORDS[domain].has(token)) {
        hits[domain] += 1;
        uniqueHits[domain].add(token);
      }
    }
  }

  for (const domain of Object.keys(DOMAIN_KEYWORDS) as Array<Exclude<DomainId, 'general'>>) {
    const density = (hits[domain] / totalTokens) * 1000;
    const variety = uniqueHits[domain].size * 1.8;
    scores[domain] += density + variety;
  }

  let bestDomain: DomainId = 'general';
  let bestScore = 0;

  for (const domain of Object.keys(scores) as Array<Exclude<DomainId, 'general'>>) {
    if (scores[domain] > bestScore) {
      bestScore = scores[domain];
      bestDomain = domain;
    }
  }

  if (bestScore < 14) {
    return 'general';
  }

  return bestDomain;
}

export function detectPageDomain(doc: Document): DomainId {
  const signals = collectDomSignals(doc);
  const sampleText = doc.body?.innerText ?? doc.documentElement?.textContent ?? '';
  return classifyDomainFromTextAndSignals(sampleText, signals);
}
