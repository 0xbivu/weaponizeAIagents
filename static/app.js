"use strict";
const $ = id => document.getElementById(id);
let token = "", selected = null, current = null, page = "welcome", connectionTab = "models";
let profiles = [], servers = [], rows = [], editId = null, profileEditId = null, mcpEditId = null;
let lastEvents = null, lastChat = null, pollBusy = false, container = false;
let testingGuide = null;
const terminal = ["finished", "partial", "failed", "stopped", "interrupted"];
const labels = {authorization:"Authorization",dns:"DNS resolution",ports:"TCP port checks",http_headers:"HTTP & TLS trust",discovery:"Public metadata",http_methods:"HTTP methods",cors:"CORS probe",planner:"Planner agent",analyst:"Reviewer agent",runner:"Assessment",operator:"Operator",operator_note:"Manual evidence",retest:"Retest",mcp:"MCP tool",engagement_updated:"Engagement updated",subdomain_discovery:"Subdomain discovery",mcp_agent:"MCP agent action"};
const workflows = [
  ["01 · Scope & planning", "Operator directed", "Authorization, assets, exclusions, objectives and agreed methods. Engagements have no expiry unless you choose one."],
  ["02 · Discovery & configuration", "Native checks", "DNS, selected TCP ports, HTTP metadata, HTTPS trust, advertised methods and CORS. Subdomain discovery checks eight common names; known allowed hosts receive baseline checks."],
  ["03 · Identity, sessions & access control", "Guided validation", "WSTG identity, authentication, authorization and session testing; ASVS verification with approved test accounts and synthetic records."],
  ["04 · Input handling, APIs & business logic", "Guided validation", "WSTG input, error, cryptography, client-side and business-logic categories; OWASP API Security risks. Use explicit, approved tests and record results."],
  ["05 · Infrastructure & impact validation", "Guided / MCP tools", "PTES discovery, vulnerability analysis and least-impact validation. MCP tools extend capabilities through operator-invoked actions; do not infer execution from chat."],
  ["06 · Reporting & retesting", "Evidence review", "Cite evidence, distinguish hypotheses from verified findings, explain severity and remediation, document coverage gaps, and create a fresh retest."]
];
async function loadTestingGuide() {
  testingGuide = await api("/api/testing-guide");
  for (const category of testingGuide.categories) $("guide-category").append(new Option(category.title, category.id));
  renderTestingGuide();
}
function guideMessage(text) { switchTab("chat"); $("chat-input").value = text; $("chat-input").focus(); }
function renderTestingGuide() {
  if (!testingGuide) return;
  const query = $("guide-search").value.trim().toLowerCase(), selectedCategory = $("guide-category").value;
  $("testing-guide-list").replaceChildren(); let matches = 0;
  for (const category of testingGuide.categories) {
    if (selectedCategory && category.id !== selectedCategory) continue;
    const tests = category.tests.filter(test => `${test.id} ${test.title} ${test.what_to_test} ${test.look_for} ${category.title}`.toLowerCase().includes(query));
    if (!tests.length) continue; matches += tests.length;
    const group = node("details", undefined, "guide-category"); group.open = !!query || !!selectedCategory;
    group.append(node("summary", `${category.title} · ${tests.length} ${tests.length===1?"test":"tests"}`));
    group.append(node("p", `Prerequisites: ${category.prerequisites}`, "small muted"), node("p", `Evidence to record: ${category.evidence}`, "small muted"));
    for (const test of tests) {
      const card = node("article", undefined, "guide-test"); card.dataset.testId = test.id;
      card.append(node("span", test.id, "eyebrow"), node("h3", test.title));
      for (const [label, text] of [["What to test", test.what_to_test], ["What to look for", test.look_for]]) { card.append(node("h4", label), node("p", text)); }
      const actions = node("div", undefined, "toolbar");
      actions.append(actionButton("Guide agent through this test", () => guideMessage(`Guide this engagement through ${test.id}: ${test.title}.\nWhat to test: ${test.what_to_test}\nWhat to look for: ${test.look_for}\nPrerequisites: ${category.prerequisites}\nEvidence: ${category.evidence}\nGive a scope-specific procedure, expected secure behavior, suitable available tools and next steps. Use the current evidence and identify anything still not tested.`)));
      actions.append(actionButton("Record result", () => { switchTab("activity"); $("note").value = `${test.id} — ${test.title}\nOutcome (not tested / inconclusive / observation / verified finding / not applicable):\nAsset and test identity:\nExpected behavior:\nObserved behavior and evidence IDs:\nRemediation and retest:\n`; $("note").focus(); }));
      const reference = node("a", "WSTG reference ↗", "button quiet"); reference.href = test.reference; reference.target = "_blank"; reference.rel = "noopener noreferrer"; actions.append(reference);
      card.append(actions); group.append(card);
    }
    $("testing-guide-list").append(group);
  }
  $("guide-count").textContent = `${matches} of ${testingGuide.categories.reduce((sum, category) => sum + category.tests.length, 0)} testing scenarios · guidance is included in every model request`;
  if (!matches) $("testing-guide-list").append(node("p", "No matching tests. Try another topic or category.", "empty-state"));
}
function node(tag, text, className) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; }
function notice(text, error = false) { $("notice").textContent = text; $("notice").className = error ? "error" : ""; $("notice").hidden = false; }
async function api(path, options = {}) {
  const response = await fetch(path, {...options, headers:{"Content-Type":"application/json","X-Agent-Key":token,...options.headers}});
  if (!response.ok) { let message = `Request failed (${response.status})`; try { message = (await response.json()).error || message; } catch (_) {} throw new Error(message); }
  return response.json();
}
const post = (path, body = {}) => api(path, {method:"POST",body:JSON.stringify(body)});
const localDate = value => value ? new Date(value * 1000).toLocaleString() : "No expiry";
function inputDate(value) { if (!value) return ""; const date = new Date(value * 1000); date.setMinutes(date.getMinutes()-date.getTimezoneOffset()); return date.toISOString().slice(0,16); }
function showPage(name) { page = name; for (const el of document.querySelectorAll(".page")) el.hidden = el.id !== name; $("breadcrumb").textContent = name === "connections" ? (connectionTab === "models" ? "Agents & Models" : "MCP connections") : name === "assessment" ? (current?.scope.name || "Engagement") : "Overview"; }
function switchTab(name) { for (const button of document.querySelectorAll("[data-tab]")) { const active = button.dataset.tab === name; button.setAttribute("aria-selected",String(active)); $("tab-"+button.dataset.tab).hidden = !active; } }
function profileName(id) { return profiles.find(p => p.id === id)?.name || "Not assigned"; }
function fillSelect(id, items, empty, value = "") { const select = $(id); select.replaceChildren(new Option(empty,"")); for (const item of items) select.append(new Option(item.name,item.id)); select.value = value || ""; }
function saveSelection() { try { localStorage.setItem("agent-guide-engagement",selected || ""); } catch (_) {} }
async function loadConnections() {
  [profiles, servers] = await Promise.all([api("/api/profiles"),api("/api/mcp")]);
  $("profile-count").textContent = profiles.length; $("mcp-count").textContent = servers.length; $("model-indicator").className = profiles.length ? "dot connected" : "dot";
  renderConnections();
}
async function loadTasks() {
  rows = await api("/api/assessments"); $("task-count").textContent = rows.length; $("tasks").replaceChildren();
  if (!rows.length) $("tasks").append(node("p","Create your first engagement.","small muted"));
  for (const task of rows) { const button = node("button",undefined,`task-link${task.id === selected ? " selected" : ""}`); button.append(node("strong",task.name),node("small",task.status)); button.onclick = () => selectTask(task.id).catch(error=>notice(error.message,true)); $("tasks").append(button); }
}
async function selectTask(id) { selected = id; lastEvents = null; lastChat = null; await refresh(true); renderToolServers(); saveSelection(); showPage("assessment"); switchTab("coverage"); await loadTasks(); }
function renderEvents(events) {
  const signature = events.map(e=>e.id).join(","); if (signature === lastEvents) return; lastEvents = signature;
  const open = new Set([...$("events").querySelectorAll("details[open]")].map(el=>el.dataset.event)); $("events").replaceChildren(); $("event-count").textContent = events.length;
  if (!events.length) $("events").append(node("div","Run an assessment or add evidence to begin.","empty-state"));
  for (const event of events) { const detail = node("details",undefined,`event ${event.status}`); detail.dataset.event=event.id; detail.open=open.has(event.id); const summary=node("summary"); summary.append(node("span",event.id,"event-id"),node("span",labels[event.tool]||event.tool,"event-name"),node("span",event.data.message||event.data.focus||event.status,"event-summary"),node("time",new Date(event.at*1000).toLocaleTimeString())); detail.append(summary,node("pre",JSON.stringify(event.data,null,2))); $("events").append(detail); }
}
function renderChat(task) {
  const messages = task.chat || [], signature = `${task.id}:${messages.length}`; if (signature === lastChat) return; lastChat = signature; $("chat-messages").replaceChildren();
  if (!messages.length) $("chat-messages").append(node("div",task.agents?.planner || task.agents?.reviewer ? "Your agent is connected. Ask it to plan the engagement, explain evidence or guide the next test." : "Connect a model in Agents & Models, then use Assign models & tools to give this engagement an agent.","empty-state"));
  for (const message of messages) { const bubble = node("article",undefined,`chat-message ${message.role}`); bubble.append(node("small",message.role === "user" ? "YOU" : "ENGAGEMENT AGENT"),node("pre",message.content)); $("chat-messages").append(bubble); }
}
async function refresh(force = false) {
  if (!selected || (!force && pollBusy)) return; pollBusy = true; const id = selected;
  try {
    const task = await api(`/api/assessments/${id}`); if (selected !== id) return;
    const changed = current?.id === id && current.status !== task.status, taskChanged = current?.id !== id; current = task;
    $("assessment-name").textContent = task.scope.name; $("assessment-target").textContent = task.scope.target; $("status").textContent = task.status === "finished" ? "Run finished" : task.status === "partial" ? "Finished with gaps" : task.status; $("status").className = `badge ${task.status}`;
    $("auth-ref").textContent = task.scope.authorization || "Not specified"; $("scope-ports").textContent = task.scope.ports.join(", "); $("scope-expiry").textContent = localDate(task.scope.expires_at); $("scope-notes").textContent = task.scope.notes;
    $("scope-hosts").textContent = `Subdomains: ${task.scope.subdomain_mode || "none"} · ${(task.scope.subdomains || []).join(", ") || "main target"}${task.scope.excluded_hosts?.length ? ` · Excluded: ${task.scope.excluded_hosts.join(", ")}` : ""}`;
    $("discover-hosts").disabled = task.scope.subdomain_mode !== "all" || task.status === "running";
    $("scope-changed").hidden = !task.run_scope || JSON.stringify(task.run_scope) === JSON.stringify(task.scope);
    $("run").hidden = task.status !== "ready"; $("stop").hidden = task.status !== "running"; $("edit").disabled = task.status === "running"; $("configure-agents").disabled = task.status === "running"; $("retest").hidden = !terminal.includes(task.status);
    $("agent-summary").textContent = `Planner: ${profileName(task.agents?.planner)}  ·  Reviewer: ${profileName(task.agents?.reviewer)}  ·  ${task.auto_tools?.length||0} automatic MCP tools`;
    $("chat-model").textContent = profileName(task.agents?.planner || task.agents?.reviewer);
    $("report").textContent = task.report || "The report is generated after the checks finish. Evidence collected so far can be exported at any time.";
    renderEvents(task.events); renderChat(task); if (taskChanged) renderToolServers(); if (page === "assessment") $("breadcrumb").textContent = task.scope.name;
    if (changed) await loadTasks();
  } finally { pollBusy=false; }
}
function openConnections(tab = "models") { connectionTab = tab; showPage("connections"); renderConnections(); }
function actionButton(label, action, className = "button") { const button=node("button",label,className); button.onclick=async()=>{button.disabled=true; try { await action(); } catch(error) {notice(error.message,true);} finally{button.disabled=false;}}; return button; }
function renderConnections() {
  const isModel=connectionTab === "models"; $("connections-title").textContent=isModel ? "Agents & Models" : "MCP connections";
  $("connections-intro").textContent=isModel ? "Connect a hosted or local model server, then assign Planner and Reviewer roles." : "Add tool servers, discover their capabilities and enable them per engagement.";
  $("add-connection").textContent=isModel ? "+ Connect model" : "+ Connect MCP server"; $("model-list").hidden=!isModel; $("mcp-list").hidden=isModel; $("connections-models").setAttribute("aria-selected",String(isModel)); $("connections-mcp").setAttribute("aria-selected",String(!isModel));
  $("connection-help").textContent=isModel ? "The same agent workflow works with your selected chat model. Keys stay in server memory or Docker environment variables and are excluded from exports. Enable MCP tools per engagement to extend the model’s testing capabilities." : "Streamable HTTP and stdio are supported. Saved tool schemas are visible before invocation. Stdio commands run inside this container; external tools have their own capabilities and network access.";
  $("model-list").replaceChildren(); $("mcp-list").replaceChildren();
  if (!profiles.length) $("model-list").append(node("div","No model connected yet. Choose Connect model to add DeepSeek, Ollama or another compatible server.","empty-state"));
  for (const profile of profiles) {
    const card=node("article",undefined,"connection-card");
    card.append(node("span","MODEL SERVER","eyebrow"),node("h3",profile.name),node("p",profile.config.model,"small"),node("p",profile.config.base_url,"small muted"),node("span",profile.verified_at ? `Tested ${localDate(profile.verified_at)}` : "Connection not tested","badge"));
    const toolbar=node("div",undefined,"toolbar"); toolbar.append(actionButton("Test connection",async()=>{notice("Testing connection…"); const result=await post(`/api/profiles/${profile.id}/test`); notice(result.message); await loadConnections();}),actionButton("Edit",()=>openModel(profile)),actionButton("Remove",async()=>{if(!confirm(`Remove the connection “${profile.name}”? Engagement evidence is preserved.`))return; await api(`/api/profiles/${profile.id}`,{method:"DELETE"}); await loadConnections();})); card.append(toolbar); $("model-list").append(card);
  }
  if (!servers.length) $("mcp-list").append(node("div","No MCP server connected. Add a Streamable HTTP endpoint or a local stdio executable.","empty-state"));
  for (const server of servers) {
    const card=node("article",undefined,"connection-card"); card.append(node("span",server.transport === "http" ? "STREAMABLE HTTP" : "STDIO PROCESS","eyebrow"),node("h3",server.name),node("p",server.transport === "http" ? server.url : `${server.command} ${server.args.join(" ")}`,"small muted"),node("span",server.checked_at ? `${server.tools.length} ${server.tools.length===1?"tool":"tools"} discovered` : "Not connected yet","badge"));
    const details=node("details"); details.append(node("summary","Available tools","small")); for(const tool of server.tools)details.append(node("p",`${tool.name}: ${tool.description || "No description"}`,"small muted")); card.append(details);
    const toolbar=node("div",undefined,"toolbar"); toolbar.append(actionButton("Connect & discover",async()=>{notice("Connecting to MCP server…"); const result=await post(`/api/mcp/${server.id}/discover`); notice(`${result.tools.length} tools discovered.`); await loadConnections();}),actionButton("Edit",()=>openMcp(server)),actionButton("Remove",async()=>{if(!confirm(`Remove MCP connection “${server.name}”?`))return; await api(`/api/mcp/${server.id}`,{method:"DELETE"}); await loadConnections();}));card.append(toolbar);$("mcp-list").append(card);
  }
}
async function openScope(editing = false) {
  await loadConnections(); editId=editing ? current.id : null; const scope=editing ? current.scope : {};
  $("scope-form").reset(); $("scope-error").textContent=""; $("scope-eyebrow").textContent=editing ? "EDIT ENGAGEMENT" : "NEW ENGAGEMENT"; $("scope-title").textContent=editing ? "Update this engagement." : "Set the scope."; $("scope-submit").textContent=editing ? "Save engagement" : "Create engagement";
  for(const [id,key] of [["target","target"],["name","name"],["authorization","authorization"],["root-domain","root_domain"],["scope-notes-input","notes"]])$(id).value=scope[key]||"";
  $("ports").value=scope.ports?.join(",")||""; $("subdomain-mode").value=scope.subdomain_mode||"none"; $("subdomains").value=(scope.subdomains||[]).join("\n"); $("excluded-hosts").value=(scope.excluded_hosts||[]).join("\n"); $("authorized").checked=!!scope.authorized;
  $("no-expiry").checked=!scope.expires_at; $("expires").value=inputDate(scope.expires_at); expiryFields();
  const defaultProfile=!editing ? profiles[0]?.id : ""; fillSelect("scope-planner",profiles,"No model · native checks only",editing ? current.agents?.planner : defaultProfile); fillSelect("scope-reviewer",profiles,"No AI reviewer",editing ? current.agents?.reviewer : defaultProfile);
  $("scope-mcp").replaceChildren(); if(!servers.length)$("scope-mcp").append(node("p","Add servers from MCP connections to enable them here.","field-help"));
  for(const server of servers){const label=node("label",undefined,"check-row");const input=document.createElement("input");input.type="checkbox";input.value=server.id;input.checked=editing&&current.mcp_servers.includes(server.id);label.append(input,document.createTextNode(server.name));$("scope-mcp").append(label);}
  $("scope-auto-tools").replaceChildren();
  for(const server of servers)for(const tool of server.tools){const label=node("label",undefined,"check-row");const input=document.createElement("input");input.type="checkbox";input.dataset.server=server.id;input.dataset.tool=tool.name;input.checked=editing&&(current.auto_tools||[]).some(p=>p.server_id===server.id&&p.tool===tool.name);label.append(input,document.createTextNode(`${server.name} · ${tool.name}`));$("scope-auto-tools").append(label);}
  if(!$("scope-auto-tools").childElementCount)$("scope-auto-tools").append(node("p","Discover a server’s tools to grant automatic access here.","field-help"));
  const enabledTools=()=>{const enabled=[...$("scope-mcp").querySelectorAll("input:checked")].map(input=>input.value);for(const input of $("scope-auto-tools").querySelectorAll("input")){input.disabled=!enabled.includes(input.dataset.server);if(input.disabled)input.checked=false;}};
  for(const input of $("scope-mcp").querySelectorAll("input"))input.onchange=enabledTools;enabledTools();
  $("scope-dialog").showModal();
}
function expiryFields(){ $("expiry-field").hidden=$("no-expiry").checked; $("expires").required=!$("no-expiry").checked; }
function lines(id){return $(id).value.split(/[\n,]+/).map(s=>s.trim()).filter(Boolean);}
async function saveScope(event){event.preventDefault();event.submitter.disabled=true;try{
  const raw=$("ports").value.trim();const ports=raw?raw.split(",").map(s=>s.trim()):[];if(ports.some(s=>!/^\d+$/.test(s))||ports.length>16||ports.some(s=>Number(s)<1||Number(s)>65535))throw new Error("Enter up to 16 ports separated by commas, or leave blank.");
  const payload={name:$("name").value.trim(),target:$("target").value.trim(),ports:ports.map(Number),authorization:$("authorization").value.trim(),expires_at:$("no-expiry").checked?null:Math.floor(new Date($("expires").value).getTime()/1000),notes:$("scope-notes-input").value,authorized:$("authorized").checked,root_domain:$("root-domain").value.trim(),subdomain_mode:$("subdomain-mode").value,subdomains:lines("subdomains"),excluded_hosts:lines("excluded-hosts"),agents:{planner:$("scope-planner").value||null,reviewer:$("scope-reviewer").value||null},mcp_servers:[...$("scope-mcp").querySelectorAll("input:checked")].map(input=>input.value),auto_tools:[...$("scope-auto-tools").querySelectorAll("input:checked")].map(input=>({server_id:input.dataset.server,tool:input.dataset.tool}))};
  const task=editId?await api(`/api/assessments/${editId}`,{method:"PUT",body:JSON.stringify(payload)}):await post("/api/assessments",payload);$("scope-dialog").close();await selectTask(task.id);renderToolServers();notice(editId?"Engagement updated. Historical run evidence is preserved.":"Engagement created. Your agent and scope are ready.");
}catch(error){$("scope-error").textContent=error.message;}finally{event.submitter.disabled=false;}}
const presets={deepseek:{url:"https://api.deepseek.com",model:"deepseek-flash",help:"Use a DeepSeek API key. For a local DeepSeek model, choose Ollama or your own model server."},ollama:{url:"http://ollama:11434/v1",model:"",help:"Enable the optional local-model Docker profile and install the model you want. For an existing host server, use Custom with host.docker.internal and its port."},huggingface:{url:"https://router.huggingface.co/v1",model:"",help:"Use an available chat model from your inference provider account."},custom:{url:"",model:"",help:"Use your server’s chat-completions base URL, usually ending in /v1. Private container names and LAN inference servers can use HTTP; public servers require HTTPS."}};
function providerFields(){const choice=$("provider").value;$("provider-help").textContent=presets[choice].help;$("thinking-field").hidden=choice!=="deepseek";}
function openModel(profile=null){
  profileEditId=profile?.id||null;$("model-form").reset();$("model-message").textContent="";$("model-options").replaceChildren();
  const base=profile?.config.base_url||"";
  const choice=profile?(base.includes("api.deepseek.com")?"deepseek":base.includes("ollama:")?"ollama":base.includes("huggingface.co")?"huggingface":"custom"):"deepseek";
  $("provider").value=choice;$("base-url").value=profile?base:presets[choice].url;$("model-id").value=profile?.config.model||presets[choice].model;$("connection-name").value=profile?.name||"";$("api-key-env").value=profile?.api_key_env||"";$("max-tokens").value=profile?.config.max_tokens||8192;$("thinking").checked=profile?.config.thinking===true;$("clear-key-row").hidden=!profile;
  providerFields();$("model-dialog").showModal();
}
function draftModel(){return{kind:"api",base_url:$("base-url").value.trim(),model:$("model-id").value.trim(),api_key:$("api-key").value,max_tokens:Number($("max-tokens").value),thinking:$("provider").value==="deepseek"?$("thinking").checked:null};}
async function loadModels(){const button=$("load-models");button.disabled=true;$("model-message").textContent="Loading models…";try{const draft=draftModel(),saved=profiles.find(p=>p.id===profileEditId);const useSaved=saved&&saved.config.base_url===draft.base_url&&!draft.api_key;const data=useSaved?await api(`/api/profiles/${saved.id}/models`):await post("/api/models/discover",draft);$("model-options").replaceChildren(...data.models.map(id=>new Option(id,id)));if(data.models.length&&!data.models.includes($("model-id").value))$("model-id").value=data.models[0];$("model-message").textContent=data.models.length?`${data.models.length} models loaded. Choose from the Model field.`:"No models are installed or available on this server yet.";}catch(error){$("model-message").textContent=error.message;}finally{button.disabled=false;}}
async function saveModel(event){event.preventDefault();event.submitter.disabled=true;try{const payload={...draftModel(),name:$("connection-name").value.trim(),api_key_env:$("api-key-env").value.trim(),clear_key:$("clear-key").checked};const profile=profileEditId?await api(`/api/profiles/${profileEditId}`,{method:"PUT",body:JSON.stringify(payload)}):await post("/api/profiles",payload);$("model-dialog").close();await loadConnections();openConnections("models");notice(`Connection saved: ${profile.name}. Test it, then assign it to an engagement.`);}catch(error){$("model-message").textContent=error.message;}finally{event.submitter.disabled=false;}}
function mcpFields(){const stdio=$("mcp-transport").value==="stdio";$("mcp-http-fields").hidden=stdio;$("mcp-stdio-fields").hidden=!stdio;$("mcp-url").required=!stdio;$("mcp-command").required=stdio;}
function openMcp(server=null){mcpEditId=server?.id||null;$("mcp-form").reset();$("mcp-message").textContent="";$("mcp-name").value=server?.name||"";$("mcp-transport").value=server?.transport||"http";$("mcp-url").value=server?.url||"";$("mcp-command").value=server?.command||"";$("mcp-args").value=JSON.stringify(server?.args||[]);$("mcp-token-env").value=server?.token_env||"";mcpFields();$("mcp-dialog").showModal();}
async function saveMcp(event){event.preventDefault();event.submitter.disabled=true;try{const args=JSON.parse($("mcp-args").value||"[]");if(!Array.isArray(args)||args.some(s=>typeof s!=="string"))throw new Error("Arguments must be a JSON array of strings.");const payload={name:$("mcp-name").value.trim(),transport:$("mcp-transport").value,url:$("mcp-url").value.trim(),command:$("mcp-command").value.trim(),args,token_env:$("mcp-token-env").value.trim()};const server=mcpEditId?await api(`/api/mcp/${mcpEditId}`,{method:"PUT",body:JSON.stringify(payload)}):await post("/api/mcp",payload);$("mcp-message").textContent="Connection saved. Discovering tools…";try{await post(`/api/mcp/${server.id}/discover`);$("mcp-dialog").close();notice("MCP server connected and tools discovered.");}catch(error){$("mcp-dialog").close();notice(`Connection saved; tool discovery failed: ${error.message}`,true);}await loadConnections();openConnections("mcp");}catch(error){$("mcp-message").textContent=error.message;}finally{event.submitter.disabled=false;}}
function renderToolServers(){const old=$("tool-server").value;const enabled=servers.filter(server=>current?.mcp_servers.includes(server.id));fillSelect("tool-server",enabled,"Select an enabled server",old);if(!$("tool-server").value&&enabled.length)$("tool-server").value=enabled[0].id;renderTools();}
function renderTools(){const server=servers.find(s=>s.id===$("tool-server").value);$("tool-name").replaceChildren(new Option("Select a tool",""));for(const tool of server?.tools||[])$("tool-name").append(new Option(tool.name,tool.name));if(server?.tools.length)$("tool-name").value=server.tools[0].name;renderToolSchema();}
function renderToolSchema(){const tool=servers.find(s=>s.id===$("tool-server").value)?.tools.find(t=>t.name===$("tool-name").value);$("tool-description").textContent=tool?.description||"Enable an MCP connection in Edit engagement, then discover its tools from MCP connections.";$("tool-schema").textContent=JSON.stringify(tool?.inputSchema||{},null,2);const args={};for(const [name,property] of Object.entries(tool?.inputSchema?.properties||{})){if(["target","url","base_url"].includes(name))args[name]=current.scope.target;else if(["host","hostname"].includes(name))args[name]=new URL(current.scope.target).hostname;else if(name==="domain")args[name]=current.scope.root_domain||new URL(current.scope.target).hostname;else if(name==="ports")args[name]=property.type==="array"?current.scope.ports:current.scope.ports.join(",");else if(property.default!==undefined)args[name]=property.default;}$("tool-arguments").value=JSON.stringify(args,null,2);}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const link=document.createElement("a");link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function bind(id,action){$(id).onclick=()=>Promise.resolve().then(action).catch(error=>notice(error.message,true));}
for(const el of document.querySelectorAll("[data-close]"))el.onclick=()=>$(el.dataset.close).close();for(const el of document.querySelectorAll("[data-tab]"))el.onclick=()=>switchTab(el.dataset.tab);
for(const id of ["new-task","welcome-new"])bind(id,()=>openScope(false));for(const id of ["edit","configure-agents"])bind(id,()=>openScope(true));
for(const id of ["nav-models","open-model","welcome-connect"])bind(id,()=>openConnections("models"));bind("nav-mcp",()=>openConnections("mcp"));bind("connections-models",()=>openConnections("models"));bind("connections-mcp",()=>openConnections("mcp"));bind("add-connection",()=>connectionTab==="models"?openModel():openMcp());
$("scope-form").onsubmit=saveScope;$("no-expiry").onchange=expiryFields;$("model-form").onsubmit=saveModel;$("mcp-form").onsubmit=saveMcp;$("mcp-transport").onchange=mcpFields;
$("provider").onchange=()=>{const preset=presets[$("provider").value];$("base-url").value=preset.url;$("model-id").value=preset.model;$("api-key").value="";$("api-key-env").value="";$("thinking").checked=false;$("model-options").replaceChildren();providerFields();};
bind("load-models",loadModels);$("tool-server").onchange=renderTools;$("tool-name").onchange=renderToolSchema;
bind("run",async()=>{$("run").disabled=true;try{await post(`/api/assessments/${selected}/run`);notice("Assessment running. Use Stop run to cancel it.");switchTab("activity");await refresh(true);await loadTasks();}finally{$("run").disabled=false;}});
bind("stop",async()=>{await post(`/api/assessments/${selected}/stop`);notice("Stop requested. Completed evidence is preserved.");});
bind("retest",async()=>{const task=await post(`/api/assessments/${selected}/retest`);await selectTask(task.id);notice("Retest created with the current scope and agent assignments. Previous evidence is preserved.");});
bind("discover-hosts",async()=>{$("discover-hosts").disabled=true;try{notice("Checking eight common subdomain names…");const result=await post(`/api/assessments/${selected}/discover`);await refresh(true);notice(`${result.hosts.length} names resolved. Review known hosts in Edit engagement before the next run.`);}finally{$("discover-hosts").disabled=current?.scope.subdomain_mode!=="all";}});
bind("export",async()=>{const response=await fetch(`/api/assessments/${selected}/report`,{headers:{"X-Agent-Key":token}});if(!response.ok)throw new Error("Could not export report");download(`agent-guide-${selected}.md`,await response.text(),"text/markdown");});
bind("export-json",async()=>download(`agent-guide-${selected}.json`,JSON.stringify(await api(`/api/assessments/${selected}`),null,2),"application/json"));
$("note-form").onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;try{await post(`/api/assessments/${selected}/notes`,{text:$("note").value});$("note").value="";await refresh(true);notice("Evidence note saved.");}catch(error){notice(error.message,true);}finally{event.submitter.disabled=false;}};
$("chat-form").onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;const id=selected;try{notice("Your agent is responding…");await post(`/api/assessments/${id}/chat`,{text:$("chat-input").value});if(id===selected){$("chat-input").value="";await refresh(true);}notice("Agent reply saved.");}catch(error){notice(error.message,true);}finally{event.submitter.disabled=false;}};
$("mcp-call-form").onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;const id=selected;try{const args=JSON.parse($("tool-arguments").value);if(!args||typeof args!=="object"||Array.isArray(args))throw new Error("Arguments must be a JSON object.");if(!$("tool-server").value||!$("tool-name").value)throw new Error("Select an enabled MCP server and an advertised tool.");notice("Running the selected MCP tool…");const result=await post(`/api/assessments/${id}/mcp/call`,{server_id:$("tool-server").value,tool:$("tool-name").value,arguments:args,confirmed:true});$("tool-result").hidden=false;$("tool-result").textContent=JSON.stringify(result,null,2);await refresh(true);notice("MCP result recorded as evidence.");}catch(error){notice(error.message,true);}finally{event.submitter.disabled=false;}};
$("guide-search").oninput=renderTestingGuide;$("guide-category").onchange=renderTestingGuide;
bind("guide-plan",()=>guideMessage("Using the built-in WSTG 4.2 catalog, current scope, connected tools and recorded evidence, plan the next tests. For each test give its ID, objective, prerequisites, procedure, expected secure behavior, what to look for and evidence to collect. Prioritize coverage gaps and name any tools or test accounts still needed."));
for(const [title,status,description] of workflows){const card=node("article");card.append(node("span",status,"badge"),node("h3",title),node("p",description));$("methodology-list").append(card);}
(async()=>{try{const session=await api("/api/session");token=session.token;container=!!session.container;$("runtime-label").textContent=`${container?"Docker workspace":"Development workspace"} · v${session.version}`;await Promise.all([loadConnections(),loadTasks(),loadTestingGuide()]);let saved;try{saved=localStorage.getItem("agent-guide-engagement");}catch(_){}if(saved&&rows.some(row=>row.id===saved))await selectTask(saved);setInterval(()=>{if(selected&&page==="assessment"&&!document.hidden)refresh().catch(error=>notice(error.message,true));},1500);}catch(error){notice(`Cannot connect: ${error.message}. Start the app and reload.`,true);}})();
