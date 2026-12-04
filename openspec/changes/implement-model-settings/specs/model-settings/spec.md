## ADDED Requirements

### Requirement: Model credentials are write-only

The settings API SHALL accept an API key and MUST NOT return it or include it in errors or logs. The key MUST be stored only in a local file with mode 0600.

#### Scenario: Key never echoed
- **WHEN** settings are saved or read
- **THEN** responses contain only `hasApiKey`, never the key value

### Requirement: Endpoint and model are validated

Endpoint MUST be https, or http on loopback, without credentials/query/hash. Model ID and provider ID MUST be bounded safe strings.

#### Scenario: Insecure endpoint rejected
- **WHEN** an http endpoint on a non-loopback host is saved
- **THEN** the request is rejected and no file is written

### Requirement: Connection test is explicit

The test endpoint SHALL call the current draft connection's model list without saving it, resolving a saved key only within the same Provider, protocol and Endpoint, and return only status categories with a bounded timeout. An omitted body SHALL retain testing the saved connection.

#### Scenario: Test without configuration
- **WHEN** no model connection is configured and a test is requested
- **THEN** the request is rejected

### Requirement: Workbench exposes settings under More

The workbench sidebar MUST provide a “更多” entry containing “设置”, which opens the model settings dialog.

#### Scenario: Save from dialog
- **WHEN** the user saves valid model settings from the dialog
- **THEN** the platform applies the saved default connection to subsequent requests and the dialog reports the actual application result without requiring a restart

### Requirement: Provider models can be discovered before saving

The authenticated settings API SHALL discover model IDs using the proposed Provider, API protocol, Endpoint and optional API key without saving them. A saved key MUST only be reused when Provider, API protocol and normalized Endpoint match its saved connection. The request MUST have bounded duration and response size, MUST NOT follow redirects and MUST NOT echo credentials or upstream error bodies.

#### Scenario: Discover with unsaved credentials
- **WHEN** an operator supplies a valid connection and a new API key before selecting a model
- **THEN** the API returns unique valid model IDs from the provider without writing settings or returning the key

#### Scenario: Changed connection cannot reuse the saved secret
- **WHEN** the Provider, API protocol or Endpoint differs from the saved connection, the chosen protocol requires a key and no new key is supplied
- **THEN** discovery is rejected before making a provider request

### Requirement: Workbench supports model choice and manual fallback

The settings dialog SHALL display discovered model IDs in a selectable control, retain the current model and offer manual input when discovery is unavailable. Opening saved settings MAY discover read-only model metadata; connection changes and dialog closure MUST invalidate outstanding discovery results. Selecting a model MUST NOT save or apply it automatically.

#### Scenario: Choose and save a provider model
- **WHEN** the operator discovers models and selects one
- **THEN** the choice is kept in the form and only an explicit save persists and applies it

#### Scenario: Discovery fails or becomes stale
- **WHEN** the provider cannot return a usable list or the operator changes the connection during discovery
- **THEN** the current model remains editable and an old response cannot replace the current connection's model list

### Requirement: Protocol choice drives all model traffic

The dialog SHALL provide OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, Google Gemini and Ollama in an API protocol dropdown. Settings, discovery, connection tests and Runtime MUST use the selected protocol. Omitted protocol in legacy files or API calls MUST retain Chat Completions behavior. Protocol changes MUST invalidate in-flight discovery and MUST NOT silently overwrite the endpoint or model. Runtime MUST preserve complete tool calls, cancellation, bounded responses and explicit stream completion before executing tools.

#### Scenario: Choose a native API
- **WHEN** an operator selects a protocol and saves a compatible connection
- **THEN** reopening retains the choice and subsequent default-model requests use its authentication, message format and stream parser

#### Scenario: Key reuse stays within its connection
- **WHEN** the protocol, Provider or Endpoint changes without a new key
- **THEN** a key-required save or discovery is rejected before contacting the service

#### Scenario: Local Ollama requires no key
- **WHEN** the operator selects Ollama with no key
- **THEN** settings and Runtime can use the native API without inheriting another connection's saved key

#### Scenario: Namespaced models work end to end
- **WHEN** a provider returns a safe model ID containing slash or colon
- **THEN** discovery, settings, Runtime and role snapshots accept the same bounded ID

#### Scenario: Native context survives tool continuation
- **WHEN** Responses returns encrypted reasoning or Gemini returns signed content with a tool call
- **THEN** the complete native context is persisted before tool execution and replayed in order with the tool result on the next request, without displaying opaque metadata or accepting replay under a different protocol

### Requirement: Saved default models apply without a server restart

The platform SHALL load saved settings at startup and atomically select a new immutable Provider with its own credentials after an explicit save, including the first connection configured after startup. A conversation turn and its assistant tool loop MUST retain the selected Provider; new turns and newly dispatched preparation tasks SHALL use the latest default. Already admitted preparation profiles and Run role snapshots MUST remain unchanged. Application failures MUST be reported separately from file persistence and MUST NOT replace the last working in-memory Provider.

#### Scenario: First save after an unconfigured startup
- **WHEN** the operator tests an unsaved connection, discovers models and saves one in the main conversation page
- **THEN** both synchronous probes accept HTTP 200, no draft probe writes settings, and a subsequent conversation can use the saved model in the same process

#### Scenario: Switch while a turn is in progress
- **WHEN** a new default connection is saved during a model response or assistant tool loop
- **THEN** the original turn continues with its original Provider and credentials while a new turn selects the new connection

### Requirement: Conversation composer can select a model

The composer SHALL provide a compact model button beside the mode and send controls, opening an upward searchable list from the saved connection with refresh and settings actions. A choice MUST belong to the conversation and its local draft without changing global settings. The original command SHALL retain its chosen model and connection revision through upload, send and replay. Null SHALL follow the default; omitted legacy values SHALL inherit the conversation choice or default. Read-only and pending-send states MUST disable selection.

#### Scenario: Select and reload a draft
- **WHEN** the user types a draft, searches for another model and reloads the page
- **THEN** both the draft and selected model remain, and sending uses that model without changing another conversation or the saved default

#### Scenario: Connection changes after a choice
- **WHEN** a fresh message uses a selection from an obsolete connection revision
- **THEN** admission returns MODEL_SELECTION_UNAVAILABLE after checking conversation permissions, while a previously accepted idempotent replay returns its original receipt without a second model call
- **AND** after this definite rejection the browser retains the draft, attachments and failed original, enables selecting again and requires an explicit send for the new choice; uncertain requests remain pending

#### Scenario: Upgrade existing conversations
- **WHEN** SQLite62 is applied to existing data
- **THEN** old messages and conversations remain intact, explicit selections are immutable by input revision, and a migration failure restores the previous schema

### Requirement: Compatible gateways may report model aliases

Locally configured Chat Completions connections SHALL permit omitted finish_reason only on intermediate chunks and a safe reported model alias, persisting requested and resolved model identities in the response record. A stream MUST still have stable request and reported model identities, an explicit finish reason and DONE before success or tool execution. Legacy and strict Provider configurations MUST retain strict identity behavior.

#### Scenario: Gateway returns a streaming alias
- **WHEN** intermediate chunks omit finish_reason and the gateway consistently reports a safe model name different from the requested alias
- **THEN** a complete response succeeds and records both names

#### Scenario: Incomplete or drifting response
- **WHEN** the stream changes its reported model or has no explicit finish reason
- **THEN** it is rejected without retrying or executing partial tools
