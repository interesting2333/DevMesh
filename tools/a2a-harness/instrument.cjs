const fs=require('node:fs');
const Module=require('node:module');
const {createInstrumenter}=require('istanbul-lib-instrument');
const filename='/workspace/src/server/order-store.cjs';
const original=Module._extensions['.cjs']??Module._extensions['.js'];
Module._extensions['.cjs']=(module,path)=>{if(path!==filename)return original(module,path);const instrumenter=createInstrumenter({coverageVariable:'__devmesh_coverage__',compact:false,produceSourceMap:false});module._compile(instrumenter.instrumentSync(fs.readFileSync(path,'utf8'),path),path);};
process.once('exit',()=>{if(global.__devmesh_coverage__)fs.writeFileSync('/workspace/reports/coverage.json',JSON.stringify(global.__devmesh_coverage__));});
