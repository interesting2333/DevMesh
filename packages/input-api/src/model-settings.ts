import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { StorageError,canonical } from '@devmesh/storage-sqlite';
import { modelId,modelProtocol,modelApiBase,modelListRequest } from '@devmesh/contracts';
import type {ModelProtocol} from '@devmesh/contracts';

export type ModelSettingsInput = { providerId: string; protocol?: ModelProtocol | undefined; endpoint: string; model: string; apiKey?: string | undefined };
export type ModelSettingsView = {
  configured: boolean;
  providerId: string | null;
  protocol: ModelProtocol | null;
  endpoint: string | null;
  model: string | null;
  hasApiKey: boolean;
  updatedAt: string | null;
  connectionRevision:string|null;
};
export type ModelTestResult = { ok: boolean; status: number | null; message: string };
export type ModelConnectionInput = Omit<ModelSettingsInput, 'model'>;
export type ModelListResult = ModelTestResult & { models: string[] };
type StoredSettings = { providerId: string; protocol: ModelProtocol; endpoint: string; model: string; updatedAt: string; revision?:string };
export type RuntimeModelSettings={settings:StoredSettings;apiKey:string};

const fileMode = 0o600;
const directoryMode = 0o700;

function validateProvider(providerId: string): string {
  const value = providerId.trim();
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(value)) throw new StorageError('MODEL_SETTINGS_INVALID', 422, 'Provider id is not acceptable');
  return value;
}

function validateKey(value: string | undefined): string | undefined {
  const key = value?.trim();
  if (key && (key.length > 500 || /[\r\n]/.test(key))) throw new StorageError('MODEL_KEY_INVALID', 422, 'API key is not acceptable');
  return key || undefined;
}

function normalizeEndpoint(raw: string,protocol:ModelProtocol): string {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new StorageError('MODEL_ENDPOINT_INVALID', 422, 'Endpoint must be a valid URL'); }
  if (url.username || url.password || url.search || url.hash) throw new StorageError('MODEL_ENDPOINT_INVALID', 422, 'Endpoint must not contain credentials, query or fragment');
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new StorageError('MODEL_ENDPOINT_INVALID', 422, 'Endpoint must use https (http is allowed only on loopback)');
  if (url.pathname === '/') url.pathname = '';
  return modelApiBase(url.toString(),protocol);
}

const sameConnection=(a:StoredSettings|null,b:{providerId:string;protocol:ModelProtocol;endpoint:string})=>a?.providerId===b.providerId&&a.protocol===b.protocol&&a.endpoint===b.endpoint;
function protocolValue(value:unknown):ModelProtocol{
  const parsed=modelProtocol.safeParse(value??'openai-completions');
  if(!parsed.success)throw new StorageError('MODEL_PROTOCOL_INVALID',422,'Unsupported model API protocol');
  return parsed.data;
}

export function createModelSettingsStore(root: string) {
  const settingsPath = join(root, 'model.json');
  const secretPath = join(root, 'model-secret.json');

  const ensureDirectory = () => {
    mkdirSync(root, { recursive: true, mode: directoryMode });
    chmodSync(root, directoryMode);
  };
  const writeAtomic = (path: string, value: unknown, mode = fileMode) => {
    ensureDirectory();
    const temporary = join(root, `.${randomUUID()}.tmp`);
    writeFileSync(temporary, JSON.stringify(value) + '\n', { mode });
    chmodSync(temporary, mode);
    renameSync(temporary, path);
  };
  const readJson = <T>(path: string): T | null => {
    if (!existsSync(path)) return null;
    try { return JSON.parse(readFileSync(path, 'utf8')) as T; } catch { throw new StorageError('MODEL_SETTINGS_CORRUPT', 500, 'Local model settings are unreadable'); }
  };
  const readSecret = (settings:StoredSettings|null): string | null => {
    const stored = readJson<{ apiKey?: unknown;providerId?:string;protocol?:ModelProtocol;endpoint?:string;revision?:string }>(secretPath);
    if(!settings||stored?.revision!==undefined&&stored.revision!==settings.revision||stored?.providerId!==undefined&&!sameConnection(settings,{providerId:stored.providerId,protocol:stored.protocol??'openai-completions',endpoint:stored.endpoint??''}))return null;
    return stored && typeof stored.apiKey === 'string' && stored.apiKey.length > 0 ? stored.apiKey : null;
  };
  const readSettings = (): StoredSettings | null => {const stored=readJson<StoredSettings>(settingsPath);if(!stored)return null;const protocol=protocolValue(stored.protocol);return {...stored,protocol,endpoint:normalizeEndpoint(stored.endpoint,protocol)};};

  const view = (settings: StoredSettings | null, hasApiKey: boolean): ModelSettingsView => ({
    configured: settings !== null && (hasApiKey||settings.protocol==='ollama'),
    providerId: settings?.providerId ?? null,
    protocol: settings?.protocol ?? null,
    endpoint: settings?.endpoint ?? null,
    model: settings?.model ?? null,
    hasApiKey,
    updatedAt: settings?.updatedAt ?? null,
    connectionRevision:settings?(settings.revision??createHash('sha256').update(canonical(settings)).digest('hex').slice(0,32)):null
  });

  return {
    path: settingsPath,
    async getView(): Promise<ModelSettingsView> {
      const settings=readSettings();return view(settings, readSecret(settings) !== null);
    },
    async save(input: ModelSettingsInput): Promise<ModelSettingsView> {
      const providerId = validateProvider(input.providerId), model = input.model.trim();
      if (!modelId.safeParse(model).success) throw new StorageError('MODEL_SETTINGS_INVALID', 422, 'Model id is not acceptable');
      const protocol=protocolValue(input.protocol),endpoint = normalizeEndpoint(input.endpoint,protocol);
      const apiKey = validateKey(input.apiKey);
      const previous=readSettings(),existingKey = sameConnection(previous,{providerId,protocol,endpoint})?readSecret(previous):null;
      if (!apiKey && !existingKey&&protocol!=='ollama') throw new StorageError('MODEL_KEY_REQUIRED', 422, 'Provide an API key for this connection');
      const settings: StoredSettings = { providerId, protocol, endpoint, model, updatedAt: new Date().toISOString(),revision:randomUUID() };
      const key=apiKey??existingKey;
      if(key)writeAtomic(secretPath,{apiKey:key,providerId,protocol,endpoint,revision:settings.revision});
      else if(existsSync(secretPath))unlinkSync(secretPath);
      writeAtomic(settingsPath, settings);
      return view(settings, key !== null&&key!==undefined);
    },
    async listModels(input: ModelConnectionInput): Promise<ModelListResult> {
      const providerId = validateProvider(input.providerId),protocol=protocolValue(input.protocol), endpoint = normalizeEndpoint(input.endpoint,protocol);
      const settings = readSettings();
      const apiKey = validateKey(input.apiKey) ?? (sameConnection(settings,{providerId,protocol,endpoint}) ? readSecret(settings) : null);
      if (!apiKey&&protocol!=='ollama') throw new StorageError('MODEL_KEY_REQUIRED', 422, 'Provide an API key for this connection before listing models');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const target=modelListRequest(endpoint,protocol,apiKey);
        const response = await fetch(target.url, { headers: target.headers, signal: controller.signal, redirect: 'error' });
        if (!response.ok) {
          await response.body?.cancel();
          return { ok: false, status: response.status, models: [], message: `获取模型失败（HTTP ${response.status}），可手动输入模型 ID。` };
        }
        const chunks: Uint8Array[] = [];
        let size = 0;
        const reader = response.body?.getReader();
        if (reader) {
          try {
            while (true) {
              const chunk = await reader.read();
              if (chunk.done) break;
              size += chunk.value.byteLength;
              if (size > 1024 * 1024) {
                await reader.cancel();
                return { ok: false, status: response.status, models: [], message: '模型列表过大，请手动输入模型 ID。' };
              }
              chunks.push(chunk.value);
            }
          } finally { reader.releaseLock(); }
        }
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { data?: unknown;models?:unknown;has_more?:unknown;nextPageToken?:unknown } | null;
        const entries=protocol==='google-generative-ai'||protocol==='ollama'?payload?.models:payload?.data;
        if (!Array.isArray(entries)) return { ok: false, status: response.status, models: [], message: '服务商未返回有效模型列表，请手动输入模型 ID。' };
        const models = [...new Set(entries.flatMap(item => {
          const value=item&&typeof item==='object'?item as {id?:unknown;name?:unknown;supportedGenerationMethods?:unknown}:null;
          if(protocol==='google-generative-ai'&&Array.isArray(value?.supportedGenerationMethods)&&!value.supportedGenerationMethods.includes('generateContent'))return [];
          const raw=protocol==='google-generative-ai'||protocol==='ollama'?value?.name:value?.id;
          const id=typeof raw==='string'&&protocol==='google-generative-ai'?raw.replace(/^models\//u,''):raw;
          return typeof id === 'string' && modelId.safeParse(id).success && (!apiKey||!id.includes(apiKey)) ? [id] : [];
        }))].slice(0, 1000);
        const limited=entries.length>1000||payload?.has_more===true||typeof payload?.nextPageToken==='string'&&payload.nextPageToken.length>0;
        return { ok: true, status: response.status, models, message: limited?`已获取 ${models.length} 个模型，目录未完整返回；可手动输入其他模型 ID。`:models.length ? `已获取 ${models.length} 个模型。` : '服务商未返回可选模型，可手动输入模型 ID。' };
      } catch {
        return { ok: false, status: null, models: [], message: controller.signal.aborted?'获取模型目录超时，可重试或手动输入模型 ID。':'模型目录响应无效或连接失败，请检查网络、证书和服务地址；也可手动输入模型 ID。' };
      } finally { clearTimeout(timer); }
    },
    async test(input?:ModelConnectionInput): Promise<ModelTestResult> {
      const saved=readSettings();
      const settings=input?{providerId:validateProvider(input.providerId),protocol:protocolValue(input.protocol),endpoint:normalizeEndpoint(input.endpoint,protocolValue(input.protocol))}:saved;
      const apiKey=input?validateKey(input.apiKey)??(settings&&sameConnection(saved,settings)?readSecret(saved):null):readSecret(saved);
      if (!settings || !apiKey&&settings.protocol!=='ollama') throw new StorageError('MODEL_KEY_REQUIRED', 422, 'Provide an API key for this connection before testing');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const target=modelListRequest(settings.endpoint,settings.protocol,apiKey);
        const response = await fetch(target.url, { headers: target.headers, signal: controller.signal,redirect:'error' });
        await response.body?.cancel();
        return { ok: response.ok, status: response.status, message: response.ok ? '连接成功' : `Provider 返回 ${response.status}` };
      } catch {
        return { ok: false, status: null, message: controller.signal.aborted?'连接超时，请检查网络或服务地址。':'无法连接模型服务，请检查网络、证书及服务地址。' };
      } finally {
        clearTimeout(timer);
      }
    },
    async readForRuntime(): Promise<RuntimeModelSettings | null> {
      const settings = readSettings(), apiKey = readSecret(settings);
      if (!settings || !apiKey&&settings.protocol!=='ollama') return null;
      try { if ((statSync(secretPath).mode & 0o077) !== 0) chmodSync(secretPath, fileMode); } catch { /* mode best effort */ }
      return { settings, apiKey:apiKey??'' };
    }
  };
}

export function removeModelSettings(root: string): void {
  for (const name of ['model.json', 'model-secret.json']) {
    try { unlinkSync(join(root, name)); } catch { /* already absent */ }
  }
}
