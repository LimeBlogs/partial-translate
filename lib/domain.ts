import type { DomainId } from './types';

export const DOMAIN_ECDICT_TAGS: Record<DomainId, string[]> = {
  tech: ['计', '电', '网', '软'],
  finance: ['经', '财', '商', '金'],
  medicine: ['医', '药', '解', '生', '症', '疾'],
  law: ['法', '律'],
  science: ['数', '物', '化', '生', '天', '地', '工', '机', '建'],
  general: [],
};

const DOMAIN_KEYWORDS: Record<Exclude<DomainId, 'general'>, Set<string>> = {
  tech: new Set([
    'api', 'apis', 'kernel', 'async', 'await', 'deploy', 'deployment', 'compiler',
    'runtime', 'mutex', 'semaphore', 'shader', 'docker', 'kubernetes', 'k8s', 'latency',
    'throughput', 'webhook', 'endpoint', 'endpoints', 'refactor', 'refactoring',
    'typescript', 'javascript', 'python', 'rust', 'golang', 'linux', 'ubuntu', 'debian',
    'macos', 'unix', 'posix', 'git', 'github', 'gitlab', 'commit', 'commits', 'branch',
    'merge', 'rebase', 'pipeline', 'cicd', 'cache', 'caching', 'redis', 'memcached',
    'sql', 'nosql', 'postgres', 'postgresql', 'mysql', 'sqlite', 'mongodb', 'microservice',
    'microservices', 'container', 'containers', 'binary', 'pointer', 'pointers',
    'recursion', 'algorithm', 'algorithms', 'heap', 'stack', 'thread', 'threads',
    'multithreading', 'concurrency', 'parallelism', 'coroutine', 'protocol', 'protocols',
    'socket', 'sockets', 'tcp', 'udp', 'http', 'https', 'tls', 'ssl', 'dns', 'cdn',
    'json', 'yaml', 'toml', 'xml', 'protobuf', 'grpc', 'graphql', 'rest', 'restful',
    'oauth', 'jwt', 'token', 'tokens', 'hash', 'hashing', 'encryption', 'decryption',
    'cryptography', 'cipher', 'middleware', 'framework', 'sdk', 'cli', 'gui', 'tui',
    'regex', 'parser', 'lexer', 'ast', 'bytecode', 'opcode', 'firmware', 'bios', 'uefi',
    'driver', 'drivers', 'gpu', 'cpu', 'npu', 'tpu', 'fpga', 'asic', 'simd', 'cuda',
    'neural', 'tensor', 'tensors', 'inference', 'transformer', 'embedding', 'embeddings',
    'vector', 'llm', 'rag', 'finetune', 'quantization', 'benchmark', 'benchmarks',
    'profiler', 'profiling', 'debugger', 'debugging', 'breakpoint', 'exception',
    'traceback', 'stacktrace', 'segfault', 'schema', 'migration', 'query', 'queries',
    'index', 'indexing', 'replica', 'sharding', 'partitioning', 'cluster', 'node',
    'serverless', 'frontend', 'backend', 'fullstack', 'webpack', 'vite', 'esbuild',
    'rollup', 'babel', 'eslint', 'prettier', 'dom', 'shadowdom', 'css', 'html', 'svg',
    'wasm', 'webassembly', 'webgl', 'webgpu', 'react', 'vue', 'svelte', 'angular',
    'nextjs', 'nodejs', 'deno', 'bun', 'npm', 'pnpm', 'yarn', 'cargo', 'pip', 'maven',
    'gradle', 'cmake', 'makefile', 'syscall', 'filesystem', 'inode', 'daemon', 'cron',
    'systemd', 'nginx', 'apache', 'proxy', 'firewall', 'vpn', 'ssh', 'sftp', 'subnet',
    'cidr', 'ipv4', 'ipv6', 'packet', 'packets', 'bandwidth', 'loadbalancer',
    'telemetry', 'observability', 'prometheus', 'grafana', 'logging', 'stdout', 'stderr',
    'buffer', 'overflow', 'vulnerability', 'exploit', 'xss', 'csrf', 'sqli', 'sandbox',
    'virtualization', 'hypervisor', 'vm', 'emulator', 'transistor', 'circuit', 'voltage',
    'microcontroller', 'arduino', 'embedded', 'iot', 'repository', 'repo', 'pullrequest',
    'changelog', 'semver', 'monorepo', 'polyfill', 'hydration', 'ssr', 'csr', 'spa',
  ]),
  finance: new Set([
    'inflation', 'deflation', 'stagflation', 'disinflation', 'dividend', 'dividends',
    'equity', 'equities', 'yield', 'yields', 'bond', 'bonds', 'treasury', 'treasuries',
    'portfolio', 'portfolios', 'liquidity', 'illiquidity', 'hedge', 'hedging',
    'derivative', 'derivatives', 'futures', 'options', 'swaps', 'arbitrage', 'volatility',
    'valuation', 'valuations', 'earnings', 'revenue', 'revenues', 'ebitda', 'ebit',
    'margin', 'margins', 'recession', 'gdp', 'gnp', 'cpi', 'ppi', 'tariff', 'tariffs',
    'fiscal', 'monetary', 'interest', 'mortgage', 'mortgages', 'collateral', 'default',
    'bankruptcy', 'insolvency', 'audit', 'auditing', 'ledger', 'bookkeeping', 'asset',
    'assets', 'liability', 'liabilities', 'capital', 'capitalization', 'venture', 'vc',
    'ipo', 'spac', 'merger', 'mergers', 'acquisition', 'acquisitions', 'buyout', 'lbo',
    'shareholder', 'shareholders', 'stakeholder', 'stockholder', 'bullish', 'bearish',
    'rally', 'selloff', 'correction', 'drawdown', 'forex', 'fx', 'currency', 'currencies',
    'commodity', 'commodities', 'etf', 'etfs', 'reit', 'broker', 'brokerage', 'clearing',
    'settlement', 'underwriting', 'leverage', 'deleveraging', 'solvency', 'credit',
    'debit', 'coupon', 'maturity', 'spread', 'spreads', 'ticker', 'nasdaq', 'nyse',
    'sp500', 'dow', 'ftse', 'nikkei', 'securities', 'hedgefund', 'macroeconomic',
    'microeconomic', 'centralbank', 'fed', 'fomc', 'ecb', 'boj', 'imf', 'amortization',
    'depreciation', 'accrual', 'cashflow', 'runway', 'burnrate', 'arr', 'mrr', 'roi',
    'roe', 'roa', 'eps', 'pe', 'pb', 'dcf', 'npv', 'irr', 'wacc', 'capex', 'opex',
    'cogs', 'gaap', 'ifrs', 'balance', 'balancesheet', 'payroll', 'taxation', 'deduction',
    'subsidy', 'subsidies', 'bailout', 'stimulus', 'austerity', 'deficit', 'surplus',
    'sovereign', 'municipal', 'corporate', 'junkbond', 'bluechip', 'smallcap', 'midcap',
    'largecap', 'midmarket', 'fintech', 'custodian', 'fiduciary', 'annuity', 'pension',
    'endowment', 'syndicate', 'tranche', 'securitization', 'subprime', 'refinancing',
    'delinquency', 'foreclosure', 'insurer', 'actuary', 'premium', 'deductible',
    'reinsurance', 'remittance', 'escrow', 'invoice', 'receivable', 'payable',
    'inventory', 'turnover', 'solvency', 'downgrade', 'upgrade', 'outperform',
    'underperform', 'overweight', 'underweight', 'alpha', 'beta', 'sharpe', 'quant',
  ]),
  medicine: new Set([
    'diagnosis', 'diagnostic', 'prognosis', 'symptom', 'symptoms', 'syndrome',
    'pathology', 'pathological', 'biopsy', 'clinical', 'clinician', 'therapy',
    'therapeutic', 'dosage', 'dose', 'prescription', 'antibiotic', 'antibiotics',
    'antiviral', 'antifungal', 'analgesic', 'vaccine', 'vaccination', 'immunization',
    'immune', 'immunity', 'autoimmune', 'antibody', 'antibodies', 'antigen', 'antigens',
    'virus', 'viral', 'bacteria', 'bacterial', 'pathogen', 'pathogens', 'infection',
    'infectious', 'inflammation', 'inflammatory', 'chronic', 'acute', 'benign',
    'malignant', 'tumor', 'tumors', 'carcinoma', 'sarcoma', 'lymphoma', 'leukemia',
    'melanoma', 'metastasis', 'metastatic', 'chemotherapy', 'radiotherapy',
    'immunotherapy', 'surgical', 'surgery', 'surgeon', 'anesthesia', 'anesthetic',
    'cardiac', 'cardiovascular', 'myocardial', 'arrhythmia', 'hypertension',
    'hypotension', 'ischemia', 'stroke', 'thrombosis', 'embolism', 'pulmonary',
    'respiratory', 'pneumonia', 'asthma', 'bronchitis', 'copd', 'hepatic', 'cirrhosis',
    'hepatitis', 'renal', 'nephrology', 'dialysis', 'cerebral', 'neurological',
    'neurodegenerative', 'alzheimer', 'parkinson', 'epilepsy', 'seizure', 'migraine',
    'vascular', 'artery', 'arteries', 'vein', 'veins', 'capillary', 'aorta', 'plasma',
    'serum', 'hemoglobin', 'platelet', 'platelets', 'leukocyte', 'erythrocyte', 'anemia',
    'glucose', 'glycemic', 'insulin', 'diabetes', 'diabetic', 'endocrine', 'thyroid',
    'hormone', 'hormones', 'cortisol', 'dopamine', 'serotonin', 'enzyme', 'enzymes',
    'receptor', 'receptors', 'genome', 'genomic', 'mutation', 'mutations', 'biomarker',
    'biomarkers', 'placebo', 'cohort', 'epidemiology', 'epidemiological', 'pandemic',
    'endemic', 'outbreak', 'quarantine', 'toxicology', 'pharmacology', 'pharmacokinetics',
    'oncology', 'neurology', 'cardiology', 'dermatology', 'psychiatry', 'pediatrics',
    'obstetrics', 'gynecology', 'orthopedics', 'ophthalmology', 'radiology', 'urology',
    'gastroenterology', 'hematology', 'patient', 'patients', 'physician', 'hospital',
    'inpatient', 'outpatient', 'triage', 'icu', 'ventilator', 'catheter', 'stent',
    'transplant', 'graft', 'metabolism', 'metabolic', 'chromosome', 'protein', 'cellular',
    'histology', 'cytology', 'mri', 'ct', 'ultrasound', 'ecg', 'ekg', 'eeg', 'endoscopy',
    'rehabilitation', 'palliative', 'prophylaxis', 'contraindication', 'adverse',
    'remission', 'relapse', 'morbidity', 'mortality', 'prevalence', 'incidence',
  ]),
  law: new Set([
    'statute', 'statutes', 'statutory', 'plaintiff', 'plaintiffs', 'defendant',
    'defendants', 'verdict', 'indictment', 'indicted', 'subpoena', 'deposition',
    'affidavit', 'jurisdiction', 'jurisdictional', 'precedent', 'precedents',
    'litigation', 'litigant', 'arbitration', 'mediation', 'injunction', 'restraining',
    'tort', 'torts', 'felony', 'misdemeanor', 'acquittal', 'acquitted', 'conviction',
    'convicted', 'sentencing', 'appeal', 'appeals', 'appellate', 'tribunal', 'magistrate',
    'prosecutor', 'prosecution', 'counsel', 'attorney', 'attorneys', 'barrister',
    'solicitor', 'paralegal', 'notary', 'contract', 'contracts', 'contractual', 'breach',
    'covenant', 'indemnity', 'indemnification', 'liability', 'liable', 'negligence',
    'negligent', 'malpractice', 'fiduciary', 'probate', 'testament', 'bequest',
    'trustee', 'beneficiary', 'patent', 'patents', 'trademark', 'trademarks', 'copyright',
    'infringement', 'royalty', 'licensing', 'antitrust', 'monopoly', 'cartel',
    'compliance', 'regulatory', 'regulation', 'regulations', 'ordinance', 'decree',
    'constitutional', 'unconstitutional', 'amendment', 'clause', 'clauses', 'stipulation',
    'warrant', 'warrants', 'bail', 'parole', 'probation', 'custody', 'habeas',
    'jurisprudence', 'adjudication', 'courtroom', 'courthouse', 'docket', 'pleading',
    'motion', 'brief', 'briefs', 'lawsuit', 'lawsuits', 'legislation', 'legislative',
    'legislature', 'enactment', 'repeal', 'enforceable', 'unenforceable', 'voidable',
    'severability', 'waiver', 'estoppel', 'lien', 'encumbrance', 'easement', 'deed',
    'conveyance', 'foreclosure', 'eviction', 'tenancy', 'lessor', 'lessee', 'landlord',
    'tenant', 'defamation', 'libel', 'slander', 'perjury', 'contempt', 'bribery',
    'extortion', 'embezzlement', 'fraud', 'fraudulent', 'conspiracy', 'manslaughter',
    'homicide', 'arson', 'larceny', 'burglary', 'trespass', 'assault', 'battery',
    'extradition', 'asylum', 'treaty', 'treaties', 'ratification', 'sovereignty',
    'sanctions', 'embargo', 'tariff', 'customs', 'gdpr', 'hipaa', 'ferpa', 'privacy',
    'subrogation', 'remedy', 'remedies', 'damages', 'restitution', 'punitive',
    'compensatory', 'settlement', 'dispute', 'disputes', 'disclaimer', 'warranty',
    'warranties', 'representation', 'representations', 'arbitrator', 'juror', 'jury',
  ]),
  science: new Set([
    'theorem', 'theorems', 'lemma', 'lemmas', 'proof', 'proofs', 'corollary', 'axiom',
    'axioms', 'postulate', 'conjecture', 'hypothesis', 'hypotheses', 'experiment',
    'experimental', 'empirical', 'quantum', 'photon', 'photons', 'electron', 'electrons',
    'proton', 'protons', 'neutron', 'neutrons', 'quark', 'boson', 'fermion', 'neutrino',
    'isotope', 'isotopes', 'radioactive', 'decay', 'fission', 'fusion', 'molecule',
    'molecules', 'molecular', 'atomic', 'covalent', 'ionic', 'polymer', 'monomer',
    'catalyst', 'catalysis', 'reagent', 'solvent', 'solute', 'titration', 'oxidation',
    'reduction', 'redox', 'alkaline', 'acidic', 'molar', 'stoichiometry', 'isomer',
    'alkane', 'benzene', 'organic', 'inorganic', 'thermodynamics', 'thermodynamic',
    'entropy', 'enthalpy', 'kinetic', 'kinetics', 'momentum', 'inertia', 'torque',
    'friction', 'gravity', 'gravitational', 'relativity', 'spacetime', 'spectrum',
    'spectral', 'wavelength', 'frequency', 'amplitude', 'diffraction', 'refraction',
    'interference', 'polarization', 'resonance', 'acoustics', 'optics', 'photonics',
    'laser', 'semiconductor', 'superconductor', 'capacitance', 'inductance', 'impedance',
    'electromagnetic', 'magnetic', 'electrostatic', 'matrix', 'matrices', 'eigenvalue',
    'eigenvector', 'determinant', 'integral', 'integrals', 'derivative', 'differential',
    'laplacian', 'fourier', 'manifold', 'topology', 'topological', 'homomorphism',
    'isomorphism', 'algebra', 'algebraic', 'geometry', 'geometric', 'trigonometry',
    'polynomial', 'logarithm', 'exponential', 'stochastic', 'markov', 'bayesian',
    'regression', 'correlation', 'covariance', 'variance', 'deviation', 'distribution',
    'gaussian', 'poisson', 'binomial', 'convergence', 'divergence', 'asymptotic',
    'calculus', 'vector', 'scalar', 'tensor', 'oscillation', 'harmonic', 'pendulum',
    'fluid', 'viscosity', 'turbulence', 'laminar', 'aerodynamics', 'hydraulics',
    'metallurgy', 'alloy', 'crystal', 'crystalline', 'lattice', 'tensile', 'elasticity',
    'plasticity', 'structural', 'cantilever', 'truss', 'concrete', 'seismic', 'tectonic',
    'geology', 'geological', 'sedimentary', 'igneous', 'metamorphic', 'stratigraphy',
    'mineralogy', 'fossil', 'paleontology', 'atmosphere', 'atmospheric', 'stratosphere',
    'troposphere', 'meteorology', 'climate', 'oceanography', 'hydrology', 'ecosystem',
    'biodiversity', 'taxonomy', 'phylogeny', 'evolution', 'evolutionary', 'mitosis',
    'meiosis', 'photosynthesis', 'chlorophyll', 'ribosome', 'mitochondria', 'cytoplasm',
    'nucleus', 'rna', 'dna', 'nucleotide', 'amino', 'peptide', 'organism', 'microbe',
    'exoplanet', 'galaxy', 'galaxies', 'nebula', 'supernova', 'pulsar', 'quasar',
    'redshift', 'cosmology', 'astrophysics', 'spectroscopy', 'telescope', 'orbit',
    'orbital', 'trajectory', 'parsec', 'lightyear', 'equation', 'equations', 'formula',
  ]),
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

  if (bestScore < 8) {
    return 'general';
  }

  return bestDomain;
}

export function detectPageDomain(doc: Document): DomainId {
  const signals = collectDomSignals(doc);
  const sampleText = doc.body?.innerText ?? doc.documentElement?.textContent ?? '';
  return classifyDomainFromTextAndSignals(sampleText, signals);
}
