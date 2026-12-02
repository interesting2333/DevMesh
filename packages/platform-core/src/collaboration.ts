import {startPlatform} from './index.js';
import type {ServerConfig} from './config.js';
type PlatformOptions=NonNullable<Parameters<typeof startPlatform>[1]>;
export type CollaborationOptions=PlatformOptions&{
 scheduler:NonNullable<PlatformOptions['scheduler']>;
 workspaceLifecycle:NonNullable<PlatformOptions['workspaceLifecycle']>;
 mcp:NonNullable<PlatformOptions['mcp']>;
 identityResolver:NonNullable<PlatformOptions['identityResolver']>;
};
/** Explicit composition: never falls back to the standalone editing assistant. */
export async function startA2ACollaboration(config:Readonly<ServerConfig>,options:CollaborationOptions){
 const missing=[!config.storage&&'durable storage',!config.a2a&&'A2A registry and identities',!config.runtime&&'model runtime',!config.inputApi&&'workbench',!options?.scheduler&&'scheduler and resource allocator',!options?.workspaceLifecycle&&'managed workspace lifecycle',!options?.mcp&&'authenticated MCP tools',!options?.identityResolver&&'user identity resolver'].filter(Boolean);
 if(missing.length)throw Error('A2A_COLLABORATION_NOT_READY: '+missing.join(', '));
 if(!config.runtime!.preparation)throw Error('A2A_COLLABORATION_NOT_READY: requirement and plan preparation roles');
 return startPlatform(config,{...options,conversationOrchestration:'a2a'});
}
