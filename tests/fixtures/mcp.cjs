// Synthetic MCP fixture: returns evidence without making network requests.
const readline = require('node:readline');
readline.createInterface({input:process.stdin}).on('line',line=>{
  let request;try{request=JSON.parse(line);}catch(_){return;}
  if(request.id===undefined)return;
  let result={};
  if(request.method==='initialize')result={protocolVersion:request.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'Agent Guide fixture',version:'1'}};
  if(request.method==='tools/list')result={tools:[{name:'inspect',description:'Returns synthetic test evidence; performs no scan.',inputSchema:{type:'object',properties:{target:{type:'string'}},required:['target']}}]};
  if(request.method==='tools/call')result={content:[{type:'text',text:'Synthetic MCP evidence'}],isError:false,resultType:'complete'};
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\n');
});
