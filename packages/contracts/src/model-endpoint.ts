import {z} from 'zod';

export const modelProtocol=z.enum(['openai-completions','openai-responses','anthropic-messages','google-generative-ai','ollama']);
export type ModelProtocol=z.infer<typeof modelProtocol>;
export const modelId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/);
export const modelProtocols:ReadonlyArray<{id:ModelProtocol;label:string;endpoint:string;hint:string}>=Object.freeze([
 {id:'openai-completions',label:'OpenAI Chat Completions',endpoint:'https://api.openai.com/v1',hint:'适用于 OpenAI、DeepSeek、通义千问及其他兼容服务。'},
 {id:'openai-responses',label:'OpenAI Responses',endpoint:'https://api.openai.com/v1',hint:'使用 Responses API 的 OpenAI 或兼容服务。'},
 {id:'anthropic-messages',label:'Anthropic Messages',endpoint:'https://api.anthropic.com/v1',hint:'适用于 Claude 及 Anthropic Messages 兼容服务。'},
 {id:'google-generative-ai',label:'Google Gemini',endpoint:'https://generativelanguage.googleapis.com/v1beta',hint:'适用于 Gemini 原生 API 及兼容服务。'},
 {id:'ollama',label:'Ollama',endpoint:'http://localhost:11434',hint:'适用于 Ollama 原生 API；本机服务可不填 API Key。'}
]);

/** Accept a base or a full endpoint for the selected protocol. Preserve proxy prefixes. */
export function modelApiBase(endpoint:string,protocol:ModelProtocol='openai-completions'):string{
 const base=endpoint.replace(/\/+$/u,'');
 if(protocol==='openai-completions')return base.replace(/\/chat\/completions$/u,'');
 if(protocol==='openai-responses')return base.replace(/\/responses$/u,'');
 if(protocol==='anthropic-messages')return base.replace(/\/messages$/u,'');
 if(protocol==='google-generative-ai')return base.replace(/\/models\/[^/]+:(?:streamGenerateContent|generateContent)$/u,'');
 return base.replace(/\/api(?:\/(?:chat|tags))?$/u,'');
}

export function modelListRequest(endpoint:string,protocol:ModelProtocol,key?:string|null):{url:string;headers:Record<string,string>}{
 const headers:Record<string,string>={};
 if(protocol==='anthropic-messages'){if(key)headers['x-api-key']=key;headers['anthropic-version']='2023-06-01';}
 else if(protocol==='google-generative-ai'){if(key)headers['x-goog-api-key']=key;}
 else if(key)headers.authorization=`Bearer ${key}`;
 const path=protocol==='ollama'?'/api/tags':protocol==='anthropic-messages'?'/models?limit=1000':protocol==='google-generative-ai'?'/models?pageSize=1000':'/models';
 return {url:modelApiBase(endpoint,protocol)+path,headers};
}
