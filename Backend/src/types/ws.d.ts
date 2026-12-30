// The installed 'ws' package ships no bundled types and @types/ws cannot be
// installed here (root-owned node_modules entries block npm reify). We only
// use it as neonConfig.webSocketConstructor, so a module shim is sufficient.
declare module 'ws';
