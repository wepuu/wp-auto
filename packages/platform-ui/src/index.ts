import { isIP } from 'node:net';
import { chineseLabel } from './messages.js';
import { z } from 'zod';

const DeploymentModeSchema = z.enum(['local', 'test', 'staging', 'production']);
const OptionalHttpsUrlSchema = z.url().refine((value) => new URL(value).protocol === 'https:');

export interface ReleaseMetadata {
  readonly version: string;
  readonly revision: string;
  readonly identityProviderLabel: string;
  readonly retentionPolicyVersion: string;
  readonly compatibilityMatrixVersion: string;
}

export interface DeploymentReadinessCheck {
  readonly id: 'release' | 'legal' | 'identity' | 'residency' | 'proxy' | 'signing';
  readonly label: string;
  readonly status: 'ready' | 'pending';
  readonly detail: string;
}

export interface DeploymentReadinessReport {
  readonly ready: boolean;
  readonly checks: readonly DeploymentReadinessCheck[];
}

export interface PublicDeploymentConfig {
  readonly deploymentMode: z.infer<typeof DeploymentModeSchema>;
  readonly productName: string;
  readonly publicOrigin: string;
  readonly legalProviderName: string;
  readonly termsUrl?: string;
  readonly privacyUrl?: string;
  readonly supportUrl?: string;
  readonly statusUrl?: string;
  readonly dataRegionLabel: string;
  readonly trustedProxyCidrs: readonly string[];
  readonly release: ReleaseMetadata;
}

function exactHttpsOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.pathname !== '/'
      || url.search !== '' || url.hash !== '') throw new Error('public_origin_invalid');
  return url.origin;
}

function parseTrustedProxyCidrs(serialized: string | undefined): readonly string[] {
  if (serialized === undefined || serialized === '') return [];
  const values = z.array(z.string().min(1).max(64)).max(32).parse(JSON.parse(serialized) as unknown);
  return values.map((value) => {
    const [address, prefix, extra] = value.split('/');
    const family = address === undefined ? 0 : isIP(address);
    const numericPrefix = prefix === undefined ? undefined : Number(prefix);
    if (extra !== undefined || family === 0 || (prefix !== undefined && (!Number.isInteger(numericPrefix)
      || numericPrefix === undefined || numericPrefix < 0 || numericPrefix > (family === 4 ? 32 : 128)))) {
      throw new Error('trusted_proxy_cidr_invalid');
    }
    return value;
  });
}

function optionalHttps(environment: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = environment[name];
  return value === undefined || value === '' ? undefined : OptionalHttpsUrlSchema.parse(value);
}

export function loadPublicDeploymentConfig(
  environment: NodeJS.ProcessEnv,
  requiredPublicOrigin?: string
): PublicDeploymentConfig {
  const deploymentMode = DeploymentModeSchema.parse(environment['WEPUU_DEPLOYMENT_MODE'] ?? 'local');
  const configuredAppOrigin = environment['WEPUU_APP_PUBLIC_ORIGIN'];
  const legacyOrigin = environment['WEPUU_CONTROL_PUBLIC_ORIGIN'];
  if (configuredAppOrigin !== undefined && legacyOrigin !== undefined
      && exactHttpsOrigin(configuredAppOrigin) !== exactHttpsOrigin(legacyOrigin)) {
    throw new Error('app_public_origin_conflict');
  }
  const configuredOrigin = configuredAppOrigin ?? legacyOrigin;
  const publicOrigin = exactHttpsOrigin(requiredPublicOrigin ?? configuredOrigin ?? 'https://platform.example.test');
  if (requiredPublicOrigin !== undefined && configuredOrigin !== undefined
      && exactHttpsOrigin(requiredPublicOrigin) !== exactHttpsOrigin(configuredOrigin)) {
    throw new Error('public_origin_mismatch');
  }
  const termsUrl = optionalHttps(environment, 'WEPUU_TERMS_URL');
  const privacyUrl = optionalHttps(environment, 'WEPUU_PRIVACY_URL');
  const supportUrl = optionalHttps(environment, 'WEPUU_SUPPORT_URL');
  const statusUrl = optionalHttps(environment, 'WEPUU_STATUS_URL');
  const config: PublicDeploymentConfig = {
    deploymentMode,
    productName: z.string().min(1).max(80).parse(environment['WEPUU_PRODUCT_NAME'] ?? 'WePuu Platform'),
    publicOrigin,
    legalProviderName: z.string().min(1).max(160).parse(environment['WEPUU_LEGAL_PROVIDER_NAME'] ?? 'Provider details pending'),
    ...(termsUrl === undefined ? {} : { termsUrl }),
    ...(privacyUrl === undefined ? {} : { privacyUrl }),
    ...(supportUrl === undefined ? {} : { supportUrl }),
    ...(statusUrl === undefined ? {} : { statusUrl }),
    dataRegionLabel: z.string().min(1).max(120).parse(environment['WEPUU_DATA_REGION_LABEL'] ?? 'Not selected'),
    trustedProxyCidrs: parseTrustedProxyCidrs(environment['WEPUU_TRUSTED_PROXY_CIDRS_JSON']),
    release: {
      version: z.string().min(1).max(64).parse(environment['WEPUU_RELEASE_VERSION'] ?? '0.5.0-preview'),
      revision: z.string().min(1).max(64).parse(environment['WEPUU_RELEASE_REVISION'] ?? 'uncommitted'),
      identityProviderLabel: z.string().min(1).max(120)
        .parse(environment['WEPUU_IDENTITY_PROVIDER_LABEL'] ?? 'Identity provider pending'),
      retentionPolicyVersion: z.string().min(1).max(64)
        .parse(environment['WEPUU_RETENTION_POLICY_VERSION'] ?? 'Policy pending'),
      compatibilityMatrixVersion: z.string().min(1).max(64)
        .parse(environment['WEPUU_COMPATIBILITY_MATRIX_VERSION'] ?? '2026-10-preview')
    }
  };
  if (deploymentMode === 'staging' || deploymentMode === 'production') {
    const placeholderHost = (hostname: string): boolean => hostname === 'localhost' || isIP(hostname) !== 0
      || hostname === 'example.test' || hostname.endsWith('.example.test') || hostname.endsWith('.test')
      || hostname.endsWith('.example') || hostname.endsWith('.invalid');
    const releaseUrls = [publicOrigin, config.termsUrl, config.privacyUrl, config.supportUrl, config.statusUrl];
    if (releaseUrls.some((value) => value === undefined || placeholderHost(new URL(value).hostname))
        || config.legalProviderName === 'Provider details pending' || config.dataRegionLabel === 'Not selected'
        || config.termsUrl === undefined || config.privacyUrl === undefined || config.supportUrl === undefined
        || config.statusUrl === undefined || config.trustedProxyCidrs.length === 0
        || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(config.release.version)
        || !/^[0-9a-f]{7,64}$/u.test(config.release.revision)
        || config.release.identityProviderLabel === 'Identity provider pending'
        || !/^\d{4}-\d{2}-\d{2}$/u.test(config.release.retentionPolicyVersion)
        || !/^\d{4}-\d{2}$/u.test(config.release.compatibilityMatrixVersion)
        || (environment['WEPUU_SIGNING_KEYRING_FILE']?.length ?? 0) === 0
        || (environment['WEPUU_SIGNING_KEY_SLOT']?.length ?? 0) === 0) {
      throw new Error('public_deployment_config_incomplete');
    }
  }
  if (deploymentMode === 'staging' || deploymentMode === 'production') {
    if ((environment['WEPUU_OPERATIONS_METRICS_TOKEN']?.length ?? 0) < 32) {
      throw new Error('public_deployment_operations_token_required');
    }
  }
  return config;
}

export function evaluateDeploymentReadiness(
  config: PublicDeploymentConfig,
  environment: NodeJS.ProcessEnv
): DeploymentReadinessReport {
  const releaseReady = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(config.release.version)
    && /^[0-9a-f]{7,64}$/u.test(config.release.revision);
  const legalReady = config.legalProviderName !== 'Provider details pending'
    && config.termsUrl !== undefined && config.privacyUrl !== undefined
    && config.supportUrl !== undefined && config.statusUrl !== undefined;
  const emailDeliveryReady = environment['WEPUU_EMAIL_DELIVERY'] === 'mock'
    || (environment['WEPUU_EMAIL_DELIVERY'] === 'resend'
      && (environment['WEPUU_RESEND_API_KEY_FILE']?.length ?? 0) > 0
      && (environment['WEPUU_RESEND_FROM']?.length ?? 0) > 0);
  const identityReady = config.release.identityProviderLabel !== 'Identity provider pending'
    && (environment['WEPUU_ACCOUNT_AUTH_SECRETS_FILE']?.length ?? 0) > 0
    && emailDeliveryReady;
  const residencyReady = config.dataRegionLabel !== 'Not selected'
    && /^\d{4}-\d{2}-\d{2}$/u.test(config.release.retentionPolicyVersion);
  const proxyReady = config.trustedProxyCidrs.length > 0;
  const signingReady = (environment['WEPUU_SIGNING_KEYRING_FILE']?.length ?? 0) > 0
    && (environment['WEPUU_SIGNING_KEY_SLOT']?.length ?? 0) > 0;
  const checks: readonly DeploymentReadinessCheck[] = [
    { id: 'release', label: 'Release identity', status: releaseReady ? 'ready' : 'pending', detail: releaseReady ? 'Version and immutable revision are fixed.' : 'Set a semantic version and immutable Git revision.' },
    { id: 'legal', label: 'Public policies', status: legalReady ? 'ready' : 'pending', detail: legalReady ? 'Provider, policy, support and status links are configured.' : 'Final provider and HTTPS policy links are still required.' },
    { id: 'identity', label: 'Account identity', status: identityReady ? 'ready' : 'pending', detail: identityReady ? 'Better Auth Email OTP and protected Session secrets are configured.' : 'Configure Email OTP delivery and protected Better Auth Session secrets.' },
    { id: 'residency', label: 'Residency and retention', status: residencyReady ? 'ready' : 'pending', detail: residencyReady ? 'Region and retention policy version are fixed.' : 'Choose a data region and publish a retention policy version.' },
    { id: 'proxy', label: 'Trusted proxy boundary', status: proxyReady ? 'ready' : 'pending', detail: proxyReady ? 'Explicit proxy CIDRs are configured.' : 'No trusted proxy CIDR has been selected.' },
    { id: 'signing', label: 'Local signing custody', status: signingReady ? 'ready' : 'pending', detail: signingReady ? 'A protected local PKCS#8 key slot is configured.' : 'Configure the protected signing keyring and active key slot.' }
  ];
  return { ready: checks.every((check) => check.status === 'ready'), checks };
}

export const UI_CSP = "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export const UI_STYLES = `
:root{color-scheme:light;--ink:#17242e;--cloud:#f3f6f7;--trust:#157a6e;--signal:#246b8e;--caution:#b26a00;--fault:#b42318;--muted:#667680;--line:#d7dfe2;--paper:#fff;--shadow:0 16px 50px rgba(23,36,46,.08);font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;font-synthesis:none}
*{box-sizing:border-box}html{background:var(--cloud);color:var(--ink)}body{margin:0;min-height:100vh}a{color:var(--signal);text-decoration-thickness:.08em;text-underline-offset:.18em}a:hover{text-decoration-thickness:.14em}button,.button{border:0;border-radius:.35rem;background:var(--ink);color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font:700 1rem/1.2 inherit;min-height:2.65rem;padding:.65rem 1rem;text-decoration:none}button:hover,.button:hover{background:var(--signal)}button.danger{background:transparent;border:1px solid #e2aaa5;color:var(--fault)}button.danger:hover{background:#fff3f2}.skip-link{position:fixed;left:1rem;top:-5rem;background:var(--ink);color:#fff;padding:.75rem;z-index:20}.skip-link:focus{top:1rem}.app-shell{display:grid;grid-template-columns:15rem minmax(0,1fr);min-height:100vh}.side{background:var(--ink);color:#fff;padding:1.5rem 1.1rem;position:sticky;top:0;height:100vh}.brand{display:flex;gap:.75rem;align-items:center;font-weight:800;letter-spacing:-.025em}.brand-mark{width:2.1rem;height:2.1rem;border:1px solid #8abbb5;display:grid;place-items:center;transform:rotate(45deg)}.brand-mark>span{transform:rotate(-45deg);font-family:"Cascadia Mono",monospace;font-size:.72rem}.side nav{margin-top:3rem}.side nav a{border-left:2px solid transparent;color:#c9d5d9;display:block;padding:.65rem .8rem;text-decoration:none}.side nav a[aria-current="page"]{border-color:#61b4a9;color:#fff;background:rgba(255,255,255,.06)}.side-meta{bottom:1.5rem;color:#9babb2;font:600 .7rem/1.5 "Cascadia Mono",monospace;letter-spacing:.08em;position:absolute;text-transform:uppercase}.page{min-width:0}.topbar{align-items:center;border-bottom:1px solid var(--line);display:flex;gap:1rem;justify-content:space-between;min-height:4.75rem;padding:1rem clamp(1.25rem,4vw,3.5rem)}.tenant-label{font:700 .72rem/1.3 "Cascadia Mono",monospace;letter-spacing:.08em;text-transform:uppercase}.preview{background:#fff1d8;border:1px solid #e3b872;border-radius:999px;color:#754500;font-size:.75rem;font-weight:800;padding:.3rem .65rem}.content{margin:0 auto;max-width:88rem;padding:clamp(1.5rem,4vw,3.5rem)}.eyebrow{color:var(--trust);font:800 .74rem/1.3 "Cascadia Mono",monospace;letter-spacing:.1em;margin:0 0 .7rem;text-transform:uppercase}h1,h2,h3{letter-spacing:-.035em;margin-top:0}h1{font-size:clamp(2rem,4vw,4.2rem);line-height:.96;max-width:14ch}h2{font-size:1.35rem}p{line-height:1.65}.lede{color:#40515b;font-size:1.05rem;max-width:62ch}.grid{display:grid;gap:1rem;grid-template-columns:repeat(12,minmax(0,1fr));margin-top:2rem}.span-8{grid-column:span 8}.span-4{grid-column:span 4}.panel{background:var(--paper);border:1px solid var(--line);border-radius:.65rem;padding:clamp(1.1rem,2vw,1.6rem);box-shadow:var(--shadow)}.panel.flat{box-shadow:none}.metric{font-size:2.3rem;font-weight:800;letter-spacing:-.06em}.muted{color:var(--muted)}.trust-rail{list-style:none;margin:1.5rem 0 0;padding:0}.trust-rail li{display:grid;grid-template-columns:2rem 1fr;gap:.8rem;position:relative;padding:0 0 1.45rem}.trust-rail li:not(:last-child):before{background:var(--line);content:"";height:100%;left:.68rem;position:absolute;top:1.2rem;width:2px}.trust-dot{background:var(--paper);border:3px solid var(--trust);border-radius:50%;height:1.4rem;position:relative;width:1.4rem;z-index:1}.trust-rail strong{display:block}.trust-rail small{color:var(--muted)}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid var(--line);padding:.85rem .6rem;text-align:left;vertical-align:top}th{color:var(--muted);font:700 .7rem/1.4 "Cascadia Mono",monospace;letter-spacing:.08em;text-transform:uppercase}code,.mono{font-family:"Cascadia Mono","SFMono-Regular",monospace;font-size:.86em;overflow-wrap:anywhere}.status{align-items:center;display:inline-flex;font-size:.78rem;font-weight:800;gap:.4rem;text-transform:capitalize}.status:before{background:currentColor;border-radius:50%;content:"";height:.48rem;width:.48rem}.status.active,.status.success,.status.ready{color:var(--trust)}.status.pending,.status.warning{color:var(--caution)}.status.revoked,.status.deleted,.status.denied,.status.error{color:var(--fault)}.empty{border:1px dashed #aebbc0;padding:2rem;text-align:center}.actions{display:flex;flex-wrap:wrap;gap:.7rem}.footer{border-top:1px solid var(--line);color:var(--muted);display:flex;flex-wrap:wrap;gap:1rem;margin-top:3rem;padding-top:1.25rem;font-size:.82rem}.interaction{display:grid;min-height:100vh;place-items:center;padding:1.25rem}.interaction-card{background:#fff;border:1px solid var(--line);border-top:4px solid var(--trust);max-width:38rem;padding:clamp(1.4rem,5vw,3rem);width:100%;box-shadow:var(--shadow)}.interaction-card h1{font-size:clamp(2rem,8vw,3.5rem)}.scope-list{display:flex;flex-wrap:wrap;gap:.45rem;list-style:none;padding:0}.scope-list li{background:var(--cloud);border:1px solid var(--line);border-radius:999px;padding:.35rem .6rem;font:700 .72rem/1.4 "Cascadia Mono",monospace}.detail-list{display:grid;gap:.8rem;margin:0}.detail-list div{border-bottom:1px solid var(--line);padding-bottom:.8rem}.detail-list dt{color:var(--muted);font:700 .7rem/1.4 "Cascadia Mono",monospace;letter-spacing:.08em;text-transform:uppercase}.detail-list dd{margin:.25rem 0 0}.filter-bar{align-items:end;display:flex;flex-wrap:wrap;gap:.75rem;margin:1rem 0}.filter-bar label{display:grid;font-weight:700;gap:.3rem}.filter-bar select{background:var(--paper);border:1px solid #9fadb3;border-radius:.35rem;font:inherit;min-height:2.65rem;padding:.45rem 2.5rem .45rem .65rem}.pager{align-items:center;display:flex;gap:1rem;justify-content:space-between;margin-top:1rem}.workspace-list{display:grid;gap:.75rem;list-style:none;padding:0}.workspace-list a{background:var(--cloud);border:1px solid var(--line);border-radius:.45rem;display:block;padding:1rem;text-decoration:none}.readiness-grid{display:grid;gap:.75rem}.readiness-item{border-left:3px solid var(--line);padding:.2rem 0 .2rem 1rem}.readiness-item.ready{border-color:var(--trust)}.readiness-item.pending{border-color:var(--caution)}:focus-visible{outline:3px solid #f4a62a;outline-offset:3px}
@media(max-width:800px){.app-shell{display:block}.side{height:auto;position:static}.side nav{display:flex;gap:.2rem;margin-top:1.25rem;overflow:auto}.side nav a{border-bottom:2px solid transparent;border-left:0;white-space:nowrap}.side nav a[aria-current="page"]{border-bottom-color:#61b4a9}.side-meta{display:none}.topbar{align-items:flex-start}.grid{display:block}.panel{margin-top:1rem}.table-wrap{overflow:auto}h1{font-size:2.5rem}}
body{overflow-x:hidden}button,.button{font-family:inherit;font-size:1rem;font-weight:700;line-height:1.2}
@media(max-width:800px){.side{overflow:hidden}.side nav{max-width:100%;padding-bottom:.25rem}.side nav a{flex:0 0 auto}.topbar{display:grid;justify-items:start}.content{min-width:0;overflow:hidden;width:100%}.lede{overflow-wrap:anywhere}.panel{min-width:0}.table-wrap{max-width:100%}}
@media(max-width:800px){.side nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));overflow:visible}.side nav a{min-width:0;text-align:center;white-space:normal}}
@media(prefers-reduced-motion:no-preference){.trust-dot{transition:transform .18s ease}.trust-rail li:hover .trust-dot{transform:scale(1.15)}}
.auth-form{display:grid;gap:.75rem;margin-top:1.5rem}.auth-form label{font-weight:750}.auth-form input{background:#fff;border:1px solid #91a0a7;border-radius:.35rem;color:var(--ink);font:inherit;min-height:3rem;padding:.7rem .8rem;width:100%}.auth-form input:focus{border-color:var(--signal)}.auth-form .otp-input{font-family:"Cascadia Mono",monospace;font-size:1.5rem;font-weight:700;letter-spacing:.35em;text-align:center}.auth-secondary{border-top:1px solid var(--line);display:grid;gap:.5rem;margin-top:1.5rem;padding-top:1rem}.auth-secondary form{margin:0}.secondary{background:transparent;border:1px solid var(--line);color:var(--ink);width:100%}.secondary:disabled{cursor:not-allowed;opacity:.6}.link-button{background:transparent;color:var(--signal);min-height:2rem;padding:.3rem;text-decoration:underline}.form-notice{background:#fff4dc;border-left:3px solid var(--caution);padding:.75rem}
:root{--ink:#121212;--cloud:#f5f5f3;--trust:#287b58;--signal:#202020;--caution:#a85d08;--fault:#b42318;--muted:#737373;--line:#deded9;--paper:#fff;--accent:#f47721;--shadow:0 18px 50px rgba(0,0,0,.06);font-family:Inter,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}.app-shell{grid-template-columns:16.5rem minmax(0,1fr)}.side{background:#101011;border-right:1px solid #252527;padding:1.7rem 1.25rem}.brand{font-size:1.15rem;letter-spacing:-.04em}.brand-word{align-items:center;display:flex;gap:.7rem}.brand-word b{background:var(--accent);border-radius:.35rem;color:#111;display:grid;height:2rem;place-items:center;width:2rem}.brand-mark{display:none}.side nav{display:grid;gap:.3rem;margin-top:3.2rem}.side nav a{border:0;border-radius:.45rem;color:#a9a9ad;font-size:.9rem;font-weight:650;padding:.72rem .85rem}.side nav a:hover{background:#1b1b1d;color:#fff}.side nav a[aria-current="page"]{background:#fff;border:0;color:#111}.side-meta{font-size:.64rem}.page{background:var(--cloud)}.topbar{background:#fff;min-height:4.25rem;padding:.85rem clamp(1.25rem,3vw,3rem)}.tenant-label{color:#555;font-family:inherit;font-size:.76rem;letter-spacing:.05em}.content{max-width:94rem;padding:clamp(1.5rem,3vw,3rem)}.eyebrow{color:var(--accent);font-family:inherit;font-size:.7rem;letter-spacing:.12em}.content>h1{font-size:clamp(2.35rem,4vw,4.6rem);max-width:13ch}.panel{border-radius:.7rem;box-shadow:none}.panel:hover{border-color:#c5c5bf}.status{border:1px solid currentColor;border-radius:999px;padding:.18rem .5rem}.status:before{height:.38rem;width:.38rem}.trust-dot{border-color:var(--accent)}button,.button{background:#171717;border-radius:.4rem}button:hover,.button:hover{background:#343434}.preview{background:#fff4ea;border-color:#f2c39f;color:#8a430e}.interaction{background:#efefec;grid-template-columns:minmax(0,38rem) minmax(18rem,30rem);gap:0;justify-content:center}.interaction:after{align-items:flex-end;align-self:center;background:#111;border-radius:0 .75rem .75rem 0;color:#fff;content:"Identity at auth. Work at app. MCP data travels direct to WordPress.";display:flex;font-size:clamp(1.45rem,3vw,2.65rem);font-weight:750;letter-spacing:-.045em;line-height:1.08;min-height:34rem;padding:clamp(2rem,5vw,4rem)}.interaction-card{align-self:center;border:0;border-radius:.75rem 0 0 .75rem;box-shadow:0 24px 80px rgba(0,0,0,.1);min-height:34rem;padding:clamp(2rem,5vw,4rem)}.auth-form input{border-color:#c5c5c0;border-radius:.4rem}.auth-form input:focus{border-color:#111}.footer{font-size:.75rem}@media(max-width:900px){.interaction{display:block;padding:1rem}.interaction:after{display:none}.interaction-card{border-radius:.75rem;min-height:0}}@media(max-width:800px){body,.app-shell,.page,.content{max-width:100vw}.app-shell{display:block}.side{max-width:100vw;overflow:hidden;padding:1rem}.side nav{display:flex;margin-top:1rem;max-width:100%;overflow-x:auto;overflow-y:hidden}.side nav a{flex:0 0 auto;white-space:nowrap}.page,.content,.grid,.panel{min-width:0;width:100%}.content{padding:1.5rem}.content>h1{font-size:clamp(2.15rem,11vw,2.6rem);overflow-wrap:anywhere}.lede{max-width:100%;overflow-wrap:anywhere}.topbar{min-height:3.8rem}}
`;

export { chineseLabel };
export { sharedCopy, permissionCopy, flowCopy } from './messages.js';

export interface ShellOptions {
  readonly title: string;
  readonly eyebrow: string;
  readonly active: 'overview' | 'sites' | 'grants' | 'activity' | 'compatibility' | 'readiness' | 'account';
  readonly tenantId?: string;
  readonly pendingCount?: number;
  readonly role?: string;
  readonly searchItems?: readonly { label: string; chinese?: string; href: string }[];
  readonly deployment: PublicDeploymentConfig;
  readonly body: string;
}

function optionalLink(url: string | undefined, label: string): string {
  return url === undefined ? '' : `<a href="${escapeHtml(url)}" rel="noreferrer" data-zh="${escapeHtml(chineseLabel(label))}">${escapeHtml(label)}</a>`;
}

export function icon(name: string): string {
  return `<svg class="i" aria-hidden="true"><use href="/assets/console/icons.svg?v=3#${escapeHtml(name)}"/></svg>`;
}

export const consoleAssets = {
  'console.css': 'text/css; charset=utf-8', 'console.js': 'text/javascript; charset=utf-8',
  'flow.js': 'text/javascript; charset=utf-8',
  'language.js': 'text/javascript; charset=utf-8',
  'brandIcon.svg': 'image/svg+xml', 'icons.svg': 'image/svg+xml', 'waves.svg': 'image/svg+xml',
  'wpCore.webp': 'image/webp', 'lockArt.webp': 'image/webp', 'linkArt.webp': 'image/webp',
  'inter.woff2': 'font/woff2', 'dm-mono.woff2': 'font/woff2'
};
export function consoleAssetUrl(file: keyof typeof consoleAssets): URL {
  return new URL(file.endsWith('.js') ? '../dist/' + file : '../assets/' + file, import.meta.url);
}

const consoleHead = `<meta name="color-scheme" content="dark"><link rel="icon" href="/assets/console/brandIcon.svg">
  <link rel="stylesheet" href="/assets/console/console.css?v=3">
  <script type="module" src="/assets/console/language.js"></script>`;
const brand = '<img src="/assets/console/brandIcon.svg" width="34" height="26" alt="">WP-Auto';

const languageMenu = `<div class="language">
  <button type="button" id="localeButton" hidden aria-haspopup="menu" aria-expanded="false" aria-controls="language-menu"
    title="Language" data-zh-title="界面语言" aria-label="Language, English" data-zh-aria-label="界面语言，简体中文">
    ${icon('globe')}<span class="language-name" data-zh="简体中文">English</span><span class="language-code" data-zh="简中">EN</span>${icon('down')}
  </button>
  <div id="language-menu" role="menu" aria-labelledby="language-title" hidden>
    <div id="language-title" data-zh="界面语言">Language</div>
    <button type="button" role="menuitemradio" aria-checked="true" value="en" tabindex="-1"><span lang="en">English</span>${icon('check')}</button>
    <button type="button" role="menuitemradio" aria-checked="false" value="zh-CN" tabindex="-1"><span lang="zh-CN">简体中文</span>${icon('check')}</button>
  </div>
</div>`;

/** Shared chrome for the standalone WordPress and OAuth ceremonies. */
export function renderFlowPage(input: Readonly<{
  title: string;
  titleZh: string;
  connection: 'pairing' | 'client' | 'account';
  card: string;
}>): string {
  const wp = `<span class="mark-wp">${icon('wp')}</span>`;
  const platform = '<span class="mark-brand"><img src="/assets/console/brandIcon.svg" width="34" alt=""></span>';
  const left = input.connection === 'pairing' ? wp : `<span>${icon(input.connection === 'account' ? 'account' : 'mcp')}</span>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title data-zh="${escapeHtml(input.titleZh)}">${escapeHtml(input.title)}</title>${consoleHead}</head>
    <body class="flow-page">
      <header class="spread"><div class="brand">${brand}</div>${languageMenu}</header>
      <main><section class="panel flow-card" aria-labelledby="flow-heading">
        <div class="flow-mark" aria-hidden="true">${left}<i></i>${icon('link')}<i></i>${input.connection === 'client' ? wp : platform}</div>
        ${input.card}
      </section></main>
      <footer>${icon('shield')}<span data-zh="WP-Auto 仅负责身份认证与权限管理。">WP-Auto handles only authentication and permissions.</span></footer>
    </body></html>`;
}

export function renderShell(options: ShellOptions): string {
  const { tenantId, deployment, active } = options;
  const root = tenantId === undefined ? '/app' : `/app/tenants/${encodeURIComponent(tenantId)}`;
  const pending = options.pendingCount ?? 0;
  const workspace = tenantId === undefined ? 'Workspaces' : `Workspace ${escapeHtml(tenantId.slice(0, 8))}`;
  const navItem = (key: ShellOptions['active'], url: string, glyph: string, label: string): string =>
    `<a class="navlink" href="${url}" title="${label}" data-zh-title="${chineseLabel(label)}" aria-label="${label}" data-zh-aria-label="${chineseLabel(label)}"${key === active ? ' aria-current="page"' : ''}>
      ${icon(glyph)}<span data-zh="${chineseLabel(label)}">${label}</span>${key === 'grants' && pending ? `<b class="count">${String(pending)}</b>` : ''}</a>`;
  const preview = deployment.deploymentMode === 'local' || deployment.deploymentMode === 'test';
  const items = (options.searchItems ?? []).map(({ label, chinese, href }) =>
    `<a href="${escapeHtml(href)}"${chinese ? ` data-zh="${escapeHtml(chinese)}"` : ''}>${escapeHtml(label)}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title data-zh="${escapeHtml(chineseLabel(options.title))} · ${escapeHtml(deployment.productName)}">${escapeHtml(options.title)} · ${escapeHtml(deployment.productName)}</title>${consoleHead}
    <script type="module" src="/assets/console/console.js?v=2"></script></head>
    <body><a class="skip-link" href="#main" data-zh="跳至正文">Skip to content</a>
    <aside class="side" id="navigation">
      <div class="spread brandrow"><a class="brand" href="${root}">${brand}</a>
        <button class="tool collapse" aria-label="Collapse navigation" aria-expanded="true" aria-controls="navigation">${icon('panel')}</button>
        <button class="tool close-nav" aria-label="Close navigation" data-zh-aria-label="关闭导航">${icon('x')}</button></div>
      <nav aria-label="Primary" data-zh-aria-label="主导航">
        <div class="navgroup"><span class="section-label" data-zh="工作空间">Workspace</span>
          ${navItem('overview', root, 'grid', 'Overview')}
          ${tenantId === undefined ? '' : navItem('sites', root + '/sites', 'globe', 'Sites') +
          navItem('grants', root + '/grants', 'key', 'Authorizations') + navItem('activity', root + '/activity', 'health', 'Security activity')}
        </div><div class="navgroup">
          ${navItem('compatibility', '/app/compatibility', 'apps', 'AI compatibility')}
          ${navItem('readiness', '/app/readiness', 'rocket', 'Readiness')}
          ${navItem('account', '/app/account', 'settings', 'Account settings')}
        </div>
      </nav>
      <div class="sidefoot">
        <div class="learn"><h3 data-zh="快速上手">Getting started</h3><p data-zh="了解如何连接 WordPress 网站并授权 AI 客户端。">Connect WordPress and grant access to an AI client.</p>
          <a href="#guide" data-zh=" 查看指南">${icon('book')} View guide</a></div>
        <a class="user" href="/app/account" aria-label="Account settings" data-zh-aria-label="账户设置"><span class="avatar"></span>
          <span data-zh="我的账户">My account<small data-zh="${escapeHtml(chineseLabel(options.role ?? 'Workspaces'))}">${escapeHtml(options.role ?? 'Workspaces')}</small></span>${icon('dots')}</a>
      </div>
    </aside>
    <button class="scrim" aria-label="Dismiss menu" data-zh-aria-label="关闭菜单" tabindex="-1"></button>
    <div class="screen"><header><div class="spread bar">
      <button class="tool menu" aria-label="Open navigation" data-zh-aria-label="打开导航" aria-controls="navigation" aria-expanded="false">${icon('menu')}</button>
      <a href="/app/account" class="workspace" title="Switch workspace" data-zh-title="切换工作空间"><span>${icon('layers')}</span><b data-zh="${tenantId === undefined ? '工作空间' : '工作空间 ' + escapeHtml(tenantId.slice(0, 8))}">${workspace}</b>${icon('down')}</a>
      <div class="tools"><button class="quick" aria-label="Search workspace" data-zh-aria-label="搜索工作空间">${icon('search')}<span data-zh="搜索">Search</span><kbd>Ctrl K</kbd></button>
        ${preview ? `<span class="preview" data-zh=" 预览" title="Preview configuration" data-zh-title="预览配置">${icon('display')} Preview</span>` : ''}
        ${languageMenu}
        <a class="tool" href="#guide" aria-label="Getting started" data-zh-aria-label="快速上手">${icon('help')}</a>
        ${tenantId === undefined ? '' : `<a class="tool${pending ? ' notified' : ''}" href="${root}/grants?status=pending" data-zh-aria-label="待处理授权（${String(pending)}）" aria-label="Pending requests (${String(pending)})">${icon('bell')}</a>`}
      </div></div></header>
      <main class="content" id="main">${options.body}
        <footer><span data-zh="MCP 数据直连 WordPress">MCP data travels direct</span><span data-zh="${escapeHtml(chineseLabel(deployment.legalProviderName))}">${escapeHtml(deployment.legalProviderName)}</span>
          <span data-zh="数据存储地区：${escapeHtml(chineseLabel(deployment.dataRegionLabel))}">Data region: ${escapeHtml(deployment.dataRegionLabel)}</span>
          ${optionalLink(deployment.termsUrl, 'Terms')}${optionalLink(deployment.privacyUrl, 'Privacy')}
          ${optionalLink(deployment.supportUrl, 'Support')}${optionalLink(deployment.statusUrl, 'Status')}</footer>
      </main>
    </div>
    <dialog id="search" aria-labelledby="search-title"><div class="spread"><h2 id="search-title" data-zh="搜索工作空间">Search workspace</h2>
      <form method="dialog"><button class="tool" aria-label="Close search" data-zh-aria-label="关闭搜索">${icon('x')}</button></form></div>
      <input type="search" aria-label="Search pages, sites and clients" data-zh-aria-label="搜索页面、网站和客户端" placeholder="Search pages, sites and clients" data-zh-placeholder="搜索页面、网站和客户端" autocomplete="off">
      <div class="results">${items}</div><p role="status" hidden data-zh="没有匹配的结果。">No matches found.</p></dialog>
    <section class="guide" id="guide" aria-labelledby="guide-title">
      <div class="spread"><h2 id="guide-title" data-zh="连接 WordPress 网站">Connect a WordPress site</h2><a class="tool" href="#main" aria-label="Close guide" data-zh-aria-label="关闭指南">${icon('x')}</a></div>
      <img alt="" src="/assets/console/linkArt.webp" loading="lazy">
      <ol><li data-zh="使用管理员账户在 WordPress 中启用 WP-Auto 连接器。">As an administrator, enable the WP-Auto connector in WordPress.</li>
        <li data-zh="从 WordPress 发起连接，确认网站和工作空间。">Start the connection in WordPress and confirm the site and workspace.</li>
        <li data-zh="打开已连接的网站，将完整的 MCP 资源地址复制到 AI 客户端，然后核对请求的权限。">Open the connected site, copy its exact MCP resource into your AI client and review the requested permissions.</li></ol>
      <a class="button" href="${tenantId === undefined ? root : root + '/sites'}" data-zh="查看网站">View sites</a>
    </section>
    </body></html>`;
}

export function renderInteractionPage(input: Readonly<{
  title: string;
  heading: string;
  message: string;
  content?: string;
  accountPage?: boolean;
}>): string {
  if (input.accountPage) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title data-zh="${escapeHtml(chineseLabel(input.title))}">${escapeHtml(input.title)}</title>${consoleHead}</head>
      <body class="login"><div class="spread"><div class="brand">${brand}</div>${languageMenu}</div><main>
      <div class="art"><img src="/assets/console/lockArt.webp" alt=""></div>
      <section><h1 data-zh="${escapeHtml(chineseLabel(input.heading))}">${escapeHtml(input.heading)}</h1><p class="lede" data-zh="${escapeHtml(chineseLabel(input.message))}">${escapeHtml(input.message)}</p>${input.content ?? ''}</section>
      </main></body></html>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.title)}</title><link rel="stylesheet" href="/assets/wepuu-v1.css"></head><body class="interaction"><main class="interaction-card"><p class="eyebrow">Secure connection</p><h1>${escapeHtml(input.heading)}</h1><p class="lede">${escapeHtml(input.message)}</p>${input.content ?? ''}</main></body></html>`;
}
