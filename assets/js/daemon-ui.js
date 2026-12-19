function isLiteAdapter(){return BlueBridgeAdapter.isLite(statusData)}
function adapterFeature(name){return BlueBridgeAdapter.supports(statusData,name)}
function renderAdapterIdentity(){
  const identity=statusData.detected&&BlueBridgeAdapter.identity(statusData),badge=$('adapterIdentity');
  badge.classList.toggle('hidden',!identity);
  badge.textContent=identity?identity.label:'';
  badge.title=identity?identity.product+' — '+identity.hardware:'';
}
function renderAdapterPresentation(){
  renderAdapterIdentity();
  const lite=isLiteAdapter();
  $('outputMode').classList.toggle('hidden',lite);
  $('fixedOutput').classList.toggle('hidden',!lite);
  $('profileFeaturesHelp').textContent=lite
    ? 'Profiles store button remappings for this controller.'
    : 'Profiles are output-independent. Mapping, analog, Turbo and macros stay with the profile when the global output changes.';
  $('misterMappingHelp').textContent=lite
    ? 'Choose whether this profile uses its own MiSTer mapping or shares one with another profile.'
    : 'This identity is only used in MiSTer mode and remains saved when another output is selected.';
  $('lightbarSlotsHelp').textContent=lite
    ? 'Themes set P1/P2 and retain your P3/P4 choices. Auto uses the first BlueBridge slot. Lite supports one connected controller.'
    : 'Themes set P1/P2 and retain your P3/P4 choices. Auto follows BlueBridge connection slots, not MiSTer player assignment. Each adapter currently supports two connected controllers.';
}
function resetMapping(){if(!profileData)return;profileData.map=Array.from({length:26},(_,i)=>i<16?i:22);renderMapping();renderMacros();toast('Default mapping restored. Save to apply.')}async function renameController(index,reset=false){if(!statusData.capabilities?.controller_rename)return;const c=controllerByIndex(index);if(!c)return;const name=reset?'':prompt('Controller name (clear to restore detected name)',c.custom_name||c.name);if(name===null)return;if(new TextEncoder().encode(name.trim()).length>31){toast('Controller name must be 31 bytes or fewer',true);return}try{await post('/api/bluebridge/controllers/rename',{index,name:name.trim()});await refresh();renderPaired();toast(reset?'Controller name reset':'Controller name saved')}catch(e){toast(e.message,true)}}function changeTesterView(){buildTesterButtons();applyTesterCapabilities();updateTester()}function testerOutput(){return $('testerView')?.value==='output'}

const $=id=>document.getElementById(id);let statusData={},controllersData={controllers:[]},blockedDevicesData={blocked_devices:[]},profilesData=null,profileData=null,currentController=-1,currentProfile=-1,captureRun=0,testerTimer=null,offlineManagement=false,editorDirty=false,profileSaving=false;const sleep=ms=>new Promise(r=>setTimeout(r,ms));async function api(path,opt){const r=await fetch(path,opt);let j;try{j=await r.json()}catch(_){throw new Error(await r.text()||'Invalid response')};if(!r.ok||j.ok===false)throw new Error(j.message||'Request failed');return j}async function post(path,data={}){return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})}function toast(t,bad=false){let e=document.querySelector('.toast');if(!e){e=document.createElement('div');e.className='notice toast';e.style.cssText='position:fixed;right:18px;bottom:18px;z-index:200;max-width:340px';document.body.append(e)}e.textContent=t;e.style.borderColor=bad?'var(--danger)':'var(--accent2)';clearTimeout(e._t);e._t=setTimeout(()=>e.remove(),2600)}function showPage(name){for(const p of document.querySelectorAll('.page'))p.classList.remove('active');$(name+'Page').classList.add('active')}function controllerByIndex(i){return (controllersData.controllers||[]).find(c=>Number(c.index)===Number(i))}function selectedController(){return controllerByIndex(currentController)}function isSelectedLive(){const c=selectedController();return !!(c&&c.connected)}function outputLabels() {
  return controllerLabels().slice(0, 16);
}
function controllerLabels() {
  return profilesData?.labels || Array.from({length: 26}, (_, i) => 'Button ' + (i + 1));
}
function labels() {
  const names = controllerLabels();
  const controller = selectedController();
  const model = String(controller?.model_name || controller?.name || profilesData?.controller_name || '');
  if (!/^(?:Mobapad Chitu 2 Pro-HD(?: \(X-Input\))?|Mobapad-Pro2-HD)$/i.test(model)) return names;
  // Raw input keeps Xbox positions, while the Mobapad uses Switch face labels.
  const physical = names.slice();
  physical.splice(0, 13, 'B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', 'Select', 'Start', 'LS', 'RS', 'Home');
  return physical;
}
function label(i) {
  return labels()[i] || ('Button ' + (i + 1));
}
function capabilities(){return profilesData&&profilesData.capabilities?profilesData.capabilities:{buttons:67108863,dpad:true,left_stick:true,right_stick:true,left_trigger:true,right_trigger:true}}function sourceButtonMask(){let m=Number(capabilities().buttons??67108863);if(isSelectedLive()&&Number(statusData.button_capabilities||0))m&=Number(statusData.button_capabilities);return m}function physicalButtons(){const m=sourceButtonMask();return labels().map((n,i)=>({n,i})).filter(x=>!!(m&(1<<x.i)))}function batteryText(st=statusData){if(!st.battery_supported)return 'Unavailable';const pct=Number(st.battery_percent||0)+'%';if(Number(st.battery_state)===2)return pct+' • Charging';if(Number(st.battery_state)===3)return '100% • Full';return pct}function setConnection(ok){if(!ok){statusData.detected=false;setDS4TabVisible('touchMouse',false);setDS4TabVisible('lightbar',false);}$('connection').classList.toggle('ok',ok);$('connection').querySelector('span').textContent=ok?'BlueBridge connected':'Not connected';renderAdapterIdentity()}
async function refresh(){try{statusData=(await api('/api/bluebridge/status')).status||{};setConnection(!!statusData.detected);renderAdapterName();if(!statusData.detected)return;controllersData=(await api('/api/bluebridge/controllers')).controllers||{controllers:[]};try{blockedDevicesData=(await api('/api/bluebridge/blocked-devices')).blocked_devices||{blocked_devices:[]}}catch(_){blockedDevicesData={blocked_devices:[]}};if(currentController<0||!controllerByIndex(currentController))currentController=Number(controllersData.active??controllersData.connected_index??0);await loadProfiles(false);renderAll()}catch(e){setConnection(false);toast(e.message,true)}}
async function loadProfiles(force=true){try{profilesData=(await api('/api/bluebridge/profiles')).profiles||null;if(profilesData){currentController=Number(profilesData.controller_index);if(currentProfile<0||!(profilesData.profiles||[]).some(p=>Number(p.index)===currentProfile))currentProfile=Number(profilesData.active||0);if(force||!profileData||Number(profileData.index)!==currentProfile)profileData=(await api('/api/bluebridge/profile?index='+currentProfile)).profile||null}}catch(e){profilesData=null;profileData=null}}
function renderAll(){renderControllerModel();renderDualSenseAvailability();renderOutputOverride();renderDS4RightClick();renderDS4Settings();renderControllerCard();renderFirmware();renderProfiles();renderPaired();renderBlocked();if(profileData&&!editorDirty&&!profileSaving)renderEditor();renderControllerMode();renderControllerTabs();renderAdapterPresentation()}
function openFirmware(){showPage('firmware');renderFirmware()}function renderFirmware(){if($('firmwareInstalled'))$('firmwareInstalled').textContent=statusData.firmware?'v'+statusData.firmware:'-';if($('firmwareSchema'))$('firmwareSchema').textContent=statusData.config_schema??'-'}
const outputNames={1:'MiSTer',2:'X-Input (BlueBridge)',3:'Generic HID',4:'Nintendo Switch',5:'Xbox 360',6:'DualSense',7:'X-Input (X360)'};
const managementWarning='On some devices, this mode may lose the USB serial connection, so BlueBridge management will be unavailable. Hold BOOTSEL for 5 seconds to disconnect all controllers and return to MiSTer mode. Saved output overrides are preserved and apply again when the controller reconnects. Continue?';
let controllerModelTarget='',controllerModelSaved=0,controllerModelSaving=false;
function renderControllerModel(){
  const c=selectedController(),available=adapterFeature('controller_model_override')&&c?.model_override_available===true;
  $('controllerModelPanel').classList.toggle('hidden',!available);
  if(!available){controllerModelTarget='';return;}
  const target=JSON.stringify([usbBridge.adapterId,c.index,c.id]),saved=Number(c.model_override||0),select=$('controllerModel');
  select.options[0].textContent='Automatic ('+(Number(c.automatic_kind)===32?'Xbox Controller':'Generic Gamepad')+')';
  if(target!==controllerModelTarget||Number(select.value)===controllerModelSaved)select.value=String(saved);
  controllerModelTarget=target;controllerModelSaved=saved;
  select.disabled=controllerModelSaving;$('controllerModelSave').disabled=controllerModelSaving;
}
async function saveControllerModel(){
  const c=selectedController();if(!c||controllerModelSaving||c.model_override_available!==true||!adapterFeature('controller_model_override'))return;
  const target=JSON.stringify([usbBridge.adapterId,c.index,c.id]);if(target!==controllerModelTarget)return;
  const model=Number($('controllerModel').value);
  controllerModelSaving=true;renderControllerModel();
  try{const result=await post('/api/bluebridge/controllers/model',{index:c.index,id:c.id,model,adapter_id:usbBridge.adapterId});
    if(target!==controllerModelTarget)return;c.model_override=model;controllerModelSaved=model;
    toast(result.settings?.disconnect_requested?'Controller model saved. Disconnecting controller; turn it back on to apply the layout.':'Controller model saved. It will apply on the next controller connection.');
  }catch(e){toast(e.message,true);}finally{controllerModelSaving=false;renderControllerModel();}
}
let outputOverrideTarget='',outputOverrideSaved=0,outputOverrideSaving=false;
function renderOutputOverride(){
  const c=selectedController(),supported=adapterFeature('controller_output_override');
  $('outputOverridePanel').classList.toggle('hidden',!supported||!c);
  if(!supported||!c){outputOverrideTarget='';return;}
  const target=JSON.stringify([usbBridge.adapterId,c.index,c.id]),saved=Number(c.output_override||0),select=$('controllerOutputOverride');
  if(!select.options.length){select.append(new Option('Default (adapter output)',0));for(const group of $('outputMode').querySelectorAll('optgroup'))select.append(group.cloneNode(true));}
  if(target!==outputOverrideTarget||Number(select.value)===outputOverrideSaved)select.value=String(saved);
  outputOverrideTarget=target;outputOverrideSaved=saved;
  for(const option of select.options){const mode=Number(option.value);if(!mode)continue;const source=$('outputMode').querySelector('option[value="'+mode+'"]');option.disabled=source.disabled;option.textContent=source.textContent;}
  select.disabled=outputOverrideSaving;$('controllerOutputSave').disabled=outputOverrideSaving;
}
async function saveControllerOutput(){
  const c=selectedController();if(!c||outputOverrideSaving||!statusData.capabilities?.controller_output_override)return;
  const target=JSON.stringify([usbBridge.adapterId,c.index,c.id]);if(target!==outputOverrideTarget)return;
  const mode=Number($('controllerOutputOverride').value);
  if([5,7].includes(mode)&&!confirm('This override applies on the next controller connection. '+managementWarning))return;
  outputOverrideSaving=true;renderOutputOverride();
  try{await post('/api/bluebridge/controllers/output',{index:c.index,id:c.id,mode});
    if(target!==outputOverrideTarget)return;c.output_override=mode;outputOverrideSaved=mode;
    toast('Output override saved. It applies when the controller reconnects.');
  }catch(e){toast(e.message,true);}finally{outputOverrideSaving=false;renderOutputOverride();}
}
function supportsDualSense(firmware) {
  const version = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(firmware ?? '').trim());
  if (!version) return false;
  const [, major, minor, patch, prerelease] = version;
  return Number(major) > 1 || (Number(major) === 1 &&
    (Number(minor) > 1 || (Number(minor) === 1 && (Number(patch) > 0 || !prerelease))));
}
function renderDualSenseAvailability() {
  const lite=isLiteAdapter(),select=$('outputMode');
  select.classList.toggle('hidden',lite);
  $('fixedOutput').classList.toggle('hidden',!lite);
  for(const option of select.options){
    option.hidden=lite&&Number(option.value)!==1;
    if(lite)option.disabled=false;
  }
  for(const group of select.querySelectorAll('optgroup'))
    group.hidden=lite&&![...group.children].some(option=>!option.hidden);
  if(lite){select.value='1';select.disabled=false;return;}
  const option = select.querySelector('option[value="6"]');
  option.disabled = !supportsDualSense(statusData.firmware);
  option.textContent = 'DualSense' + (option.disabled ? ' (requires firmware v1.1.0+)' : '');
  const native=select.querySelector('option[value="7"]');
  native.disabled=!statusData.capabilities?.native_xinput_modes;
  native.textContent=outputNames[7]+(native.disabled?' (requires firmware v2.0.0+)':'');
}

function renderControllerCard(){renderDualSenseAvailability();const connected=controllerByIndex(controllersData.connected_index),managed=offlineManagement?selectedController():null;$('controllerCard').classList.remove('hidden');$('controllerManagement').classList.toggle('hidden',!(connected||managed));$('currentController').textContent=connected?connected.name:'No controller connected';$('currentState').textContent=connected?'Connected and ready for profile management':'Turn on a paired controller normally, or start pairing to add one.';$('disconnectBtn').classList.toggle('hidden',!connected);$('testerBtn').classList.toggle('hidden',!connected);$('pairBtn').classList.toggle('hidden',!!connected);$('firmware').textContent=statusData.firmware||'-';$('bluetooth').textContent=statusData.pairing?'Pairing':(statusData.bt_ready?(connected?'Connected':'Ready'):'Not ready');$('usbReady').textContent=statusData.usb_ready?'Ready':'Not ready';$('battery').textContent=connected?batteryText():'-';$('outputMode').value=String([1,2,3,4,5,6,7].includes(Number(statusData.output_mode))?Number(statusData.output_mode):1);$('activeProfile').textContent=connected?statusData.profile||'-':'-';$('pairBtn').textContent=statusData.pairing?'Stop Pairing':'Start Pairing';$('pairBtn').disabled=!statusData.pairing&&controllersData.controllers.filter(c=>c.connected).length>=Number(statusData.max_connected||1);$('pairBtn').onclick=()=>pair(!statusData.pairing)}
function renderProfiles(){const c=selectedController();$('closeControllerBtn').classList.toggle('hidden',!(offlineManagement&&c&&!c.connected));$('manageTitle').textContent=c?c.name+' Profiles':'Profiles';$('manageState').textContent=c?(c.connected?'Connected controller':'Paired • Offline — stored settings remain editable'):'Select a paired controller to manage its profiles.';$('profilePills').innerHTML='';for(const p of (profilesData&&profilesData.profiles)||[]){const b=document.createElement('button');b.className='profile-pill'+(Number(p.index)===currentProfile?' active':'');b.textContent=p.name;b.onclick=async()=>{if(profileSaving)return;editorDirty=false;currentProfile=Number(p.index);profileData=(await api('/api/bluebridge/profile?index='+currentProfile)).profile;renderAll()};$('profilePills').append(b)}$('newProfileRow').classList.toggle('hidden',!c)}
function targetOptions(sel,value){
  sel.innerHTML='';
  const group=document.createElement('optgroup');group.label='Controller buttons';
  outputLabels().forEach((n,i)=>group.append(new Option(n,i)));sel.append(group);
  if(adapterFeature('macros')&&!statusData.multi_controller){
    const mg=document.createElement('optgroup');mg.label='Macros';
    for(let i=0;i<4;i++){const m=profileData.macros?.[i]||{};mg.append(new Option((m.name||'Unnamed macro')+(m.enabled?'':' (disabled)'),16+i));}
    sel.append(mg);
  }
  const sg=document.createElement('optgroup');sg.label='Special';
  if(adapterFeature('turbo')&&!statusData.multi_controller)
    sg.append(new Option('Turbo control',Number(profileData.turbo_control_mode)===2?21:20));
  sg.append(new Option('Disabled',22));sel.append(sg);
  if(statusData.multi_controller&&!isLiteAdapter()&&Number(value)>=16&&Number(value)<=21)
    sg.append(new Option('Saved special mapping (inactive in multi mode)',value));
  sel.value=String(value);
  if(!sel.value)sel.value='22';
}
function buttonSelect(sel,value,allowNone=false){sel.innerHTML='';if(allowNone)sel.append(new Option('Not assigned',255));physicalButtons().forEach(({n,i})=>sel.append(new Option(n,i)));sel.value=String(value)}
function renderEditor(){$('crumb').textContent=(selectedController()?.name||'Controller')+' > '+profileData.name;$('profileTitle').textContent=profileData.name;$('activateBtn').classList.toggle('hidden',!isSelectedLive());$('deleteBtn').disabled=currentProfile===0;for(const e of document.querySelectorAll('.live-only'))e.classList.toggle('hidden',!isSelectedLive());renderMapping();renderAnalog();renderTurbo();renderMacros();renderAdvanced()}
function renderMapping(){const g=$('mapGrid');g.innerHTML='';physicalButtons().forEach(({n,i})=>{const row=document.createElement('div');row.className='map-item';row.dataset.input=i;const l=document.createElement('strong');l.textContent=n;const sel=document.createElement('select');sel.dataset.input=i;targetOptions(sel,profileData.map[i]);sel.onchange=()=>{profileData.map[i]=Number(sel.value);renderMacros()};const listen=document.createElement('button');listen.className='btn small listen live-only';listen.textContent='Press button';listen.onclick=()=>captureMappingDestination(i);if(!isSelectedLive())listen.classList.add('hidden');row.append(l,sel,listen);g.append(row)});$('sourceListen').classList.toggle('hidden',!isSelectedLive())}
function renderAnalog(){if(!adapterFeature('profile_tuning'))return;$('dzL').value=profileData.deadzone_left;$('dzR').value=profileData.deadzone_right;$('dzT').value=profileData.trigger_deadzone;const caps=capabilities();const inv=$('invertRows');inv.innerHTML='';[['Invert left stick X','invert_x','left_stick'],['Invert left stick Y','invert_y','left_stick'],['Invert right stick X','invert_rx','right_stick'],['Invert right stick Y','invert_ry','right_stick']].filter(x=>caps[x[2]]).forEach(([name,key])=>{const r=document.createElement('div');r.className='switch-row';r.innerHTML='<div><strong>'+name+'</strong></div><label class="switch"><input type="checkbox" '+(profileData[key]?'checked':'')+'><span class="slider"></span></label>';r.querySelector('input').onchange=e=>profileData[key]=e.target.checked;inv.append(r)})}
function makeChecks(root,mask,onchange){root.innerHTML='';physicalButtons().forEach(({n,i})=>{const l=document.createElement('label');l.className='check';const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!(mask&(1<<i));cb.onchange=()=>onchange(i,cb.checked);l.append(cb,document.createTextNode(n));root.append(l)})}function makeOutputChecks(root,mask,onchange){root.innerHTML='';outputLabels().forEach((n,i)=>{const l=document.createElement('label');l.className='check';const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!(mask&(1<<i));cb.onchange=()=>onchange(i,cb.checked);l.append(cb,document.createTextNode(n));root.append(l)})}
function renderTurbo(){if(!adapterFeature('turbo'))return;$('turboEnabled').checked=!!profileData.turbo_enabled;$('turboMode').value=String(profileData.turbo_control_mode||0);buttonSelect($('turboModifier'),profileData.turbo_modifier??8);buttonSelect($('turboControl'),profileData.turbo_control_button??13);$('turboRate').value=profileData.turbo_rate_hz||12;makeOutputChecks($('turboButtons'),Number(profileData.turbo_mask||0),(i,on)=>{if(on)profileData.turbo_mask|=(1<<i);else profileData.turbo_mask&=~(1<<i)});renderTurboHelp()}function renderTurboHelp(){const mode=Number($('turboMode').value);$('turboShortcut').classList.toggle('hidden',mode!==0);$('turboDedicated').classList.toggle('hidden',mode===0);if(mode===0){const mod=label(Number($('turboModifier').value));$('shortcutHelp').textContent=mod+' + a controller button toggles Turbo for that button. The shortcut itself is consumed and is not sent to the output.'}}
function macroAssignment(m){const target=16+m;for(let i=0;i<(profileData.map||[]).length;i++)if(Number(profileData.map[i])===target)return i;return 255}function renderMacros(){const root=$('macroList');root.innerHTML='';if(!adapterFeature('macros'))return;for(let m=0;m<4;m++){const data=profileData.macros[m]||{enabled:false,name:'',output_mask:0};const card=document.createElement('div');card.className='macro-card';card.innerHTML='<div class="macro-head"><input class="macro-name" type="text" maxlength="15" placeholder="Macro name"><label class="switch"><input class="macro-enable" type="checkbox"><span class="slider"></span></label></div><div class="macro-grid"><div class="form-group"><label>Assigned controller button</label><div class="capture-select"><select class="macro-assign"></select><button class="btn small macro-listen live-only">Press button</button></div></div><div class="form-group"><label>Status</label><div class="notice macro-status" style="margin:0"></div></div></div><div class="macro-output"><label class="subtle">Buttons sent by this macro</label><div class="button-checks macro-checks"></div></div>';const name=card.querySelector('.macro-name'),en=card.querySelector('.macro-enable'),assign=card.querySelector('.macro-assign'),listen=card.querySelector('.macro-listen');name.value=data.name||'';en.checked=!!data.enabled;buttonSelect(assign,macroAssignment(m),true);if(!isSelectedLive())listen.classList.add('hidden');name.oninput=()=>data.name=name.value;en.onchange=()=>{data.enabled=en.checked;renderMapping()};assign.onchange=()=>setMacroAssignment(m,Number(assign.value));listen.onclick=()=>captureButton('Assign '+(name.value||'macro'),i=>setMacroAssignment(m,i));card.querySelector('.macro-status').textContent=macroAssignment(m)===255?'Not assigned':('Activated by '+label(macroAssignment(m)));makeOutputChecks(card.querySelector('.macro-checks'),Number(data.output_mask||0),(i,on)=>{if(on)data.output_mask|=(1<<i);else data.output_mask&=~(1<<i)});root.append(card)}}function setMacroAssignment(m,input){for(let i=0;i<profileData.map.length;i++)if(Number(profileData.map[i])===16+m)profileData.map[i]=i<16?i:22;if(input!==255)profileData.map[input]=16+m;renderMapping();renderMacros()}
function renderAdvanced(){$('profileName').value=profileData.name||'';$('outputMode').value=String([1,2,3,4,5,6,7].includes(Number(statusData.output_mode))?Number(statusData.output_mode):1);const misterMode=!statusData.multi_controller&&Number($('outputMode').value)===1;$('misterSettings').classList.toggle('hidden',!misterMode);const sel=$('misterMapping');sel.innerHTML='';sel.append(new Option('Separate MiSTer mapping','separate'));for(const p of profilesData.profiles||[])if(Number(p.index)!==currentProfile)sel.append(new Option('Share MiSTer mapping with '+p.name,'share:'+p.index));sel.value=profileData.mapping_mode==='shared'?'share:'+profileData.shared_with:'separate';const items=[['Controller',selectedController()?.name||'-'],['Native VID','0x'+Number(selectedController()?.native_vid||0).toString(16).padStart(4,'0').toUpperCase()],['Native PID','0x'+Number(selectedController()?.native_pid||0).toString(16).padStart(4,'0').toUpperCase()]];if(misterMode)items.push(['MiSTer virtual PID','0x'+Number(profileData.mister_identity||0).toString(16).padStart(4,'0').toUpperCase()]);const g=$('advancedGrid');g.innerHTML='';items.forEach(([a,b])=>{const d=document.createElement('div');d.className='stat';d.innerHTML='<span>'+a+'</span><strong>'+b+'</strong>';g.append(d)})}async function outputChanged(){if(!adapterFeature('output_selection'))return;const mode=Number($('outputMode').value);const previous=Number(statusData.output_mode)||1;if(mode===previous)return;if(mode===6&&!supportsDualSense(statusData.firmware)){$('outputMode').value=String(previous);toast('DualSense requires BlueBridge firmware v1.1.0 or later.',true);return}if(mode===6&&!confirm('DualSense presents your paired controller as a wired DualSense for compatible computer games and apps. PS5 console support is unavailable. Continue?')){$('outputMode').value=String(previous);return}if([5,7].includes(mode)&&!confirm(managementWarning)){$('outputMode').value=String(previous);return}try{await post('/api/bluebridge/output',{mode});statusData.output_mode=mode;statusData.output=outputNames[mode];if(profileData)renderAdvanced();toast([5,7].includes(mode)?'Output changed. USB management may disconnect; hold BOOTSEL for 5 seconds to recover.':'Output changed')}catch(e){$('outputMode').value=String([1,2,3,4,5,6,7].includes(Number(statusData.output_mode))?Number(statusData.output_mode):1);toast(e.message,true)}}
function collectProfileDraft(){
  const draft=JSON.parse(JSON.stringify(profileData));
  draft.name=$('profileName').value.trim()||draft.name;
  for(const sel of $('mapGrid').querySelectorAll('select[data-input]'))draft.map[Number(sel.dataset.input)]=Number(sel.value);
  if(adapterFeature('profile_tuning'))
    for(const [id,key] of [['dzL','deadzone_left'],['dzR','deadzone_right'],['dzT','trigger_deadzone']])draft[key]=Number($(id).value);
  if(adapterFeature('turbo')){
    for(const [id,key] of [['turboRate','turbo_rate_hz'],['turboMode','turbo_control_mode'],['turboControl','turbo_control_button'],['turboModifier','turbo_modifier']])draft[key]=Number($(id).value);
    draft.turbo_enabled=$('turboEnabled').checked;
  }
  return draft;
}

$('editor').addEventListener('input',()=>{editorDirty=true});$('editor').addEventListener('change',()=>{editorDirty=true});
async function saveProfile(){if(profileSaving)return;const idx=currentProfile;const draft=collectProfileDraft();const mv=$('misterMapping').value;const oldName=profileData.name;profileSaving=true;const controls=Array.from($('editor').querySelectorAll('input,select,button')).map(e=>[e,e.disabled]);for(const [e] of controls)e.disabled=true;try{const newName=draft.name;if(newName&&newName!==oldName){await post('/api/bluebridge/profiles/rename',{index:idx,name:newName});draft.name=newName}for(let i=0;i<draft.map.length;i++)await post('/api/bluebridge/profile/map',{profile:idx,input:i,output:Number(draft.map[i])});if(adapterFeature('profile_tuning'))await post('/api/bluebridge/profile/tuning',{profile:idx,invert_x:!!draft.invert_x,invert_y:!!draft.invert_y,invert_rx:!!draft.invert_rx,invert_ry:!!draft.invert_ry,deadzone_left:draft.deadzone_left,deadzone_right:draft.deadzone_right,trigger_deadzone:draft.trigger_deadzone,turbo_enabled:draft.turbo_enabled,turbo_control_mode:draft.turbo_control_mode,turbo_control_button:draft.turbo_control_button,turbo_rate_hz:draft.turbo_rate_hz,turbo_mask:Number(draft.turbo_mask||0),turbo_modifier:draft.turbo_modifier});if(adapterFeature('macros')&&!statusData.multi_controller)for(let m=0;m<4;m++){const d=draft.macros[m];await post('/api/bluebridge/profile/macro',{profile:idx,macro:m,enabled:!!d.enabled,name:d.name||'',output_mask:Number(d.output_mask||0)})}if(!statusData.multi_controller&&mv==='separate')await post('/api/bluebridge/profile/mister-mapping',{profile:idx,mode:'separate'});else if(!statusData.multi_controller)await post('/api/bluebridge/profile/mister-mapping',{profile:idx,mode:'share',target:Number(mv.split(':')[1])});profileData=(await api('/api/bluebridge/profile?index='+idx)).profile;editorDirty=false;toast('Profile saved')}catch(e){editorDirty=true;toast(e.message,true)}finally{profileSaving=false;for(const [e,disabled] of controls)e.disabled=disabled;renderAll()}}
async function captureButton(title,onButton){if(!isSelectedLive()){toast('Controller must be connected to listen for input',true);return}const token=++captureRun;$('captureTitle').textContent=title;$('captureModal').classList.add('show');try{await post('/api/bluebridge/capture/start',{mode:'ONCE'});const end=Date.now()+10000;while(token===captureRun&&Date.now()<end){const raw=(await api('/api/bluebridge/capture/status')).capture||{};const c=testerOutput()&&raw.output?{...raw,...raw.output,dpad:[0,1,9,8,10,2,6,4,5][Number(raw.output.hat)||0]||0}:raw;if(c.ready){const i=Number(c.button);await post('/api/bluebridge/capture/stop');$('captureModal').classList.remove('show');captureRun++;onButton(i);return}await sleep(80)}if(token===captureRun){await post('/api/bluebridge/capture/stop');$('captureModal').classList.remove('show');captureRun++;toast('No controller button detected',true)}}catch(e){$('captureModal').classList.remove('show');captureRun++;toast(e.message,true)}}async function cancelCapture(){captureRun++;$('captureModal').classList.remove('show');try{await post('/api/bluebridge/capture/stop')}catch(_){}}function captureMappingSource(){captureButton('Choose the physical button to remap',i=>{const row=document.querySelector('.map-item[data-input="'+i+'"]');if(row){document.querySelectorAll('.map-item').forEach(r=>r.classList.remove('hit'));row.classList.add('hit');row.scrollIntoView({behavior:'smooth',block:'center'});row.querySelector('select').focus()}})}function captureMappingDestination(i){captureButton('Choose output for '+label(i),b=>{if(b>=16){toast('That control is an extended input and cannot be used as a direct output',true);return}profileData.map[i]=b;renderMapping();toast(label(i)+' → '+label(b))})}function captureSelect(id,title){captureButton(title,i=>{$(id).value=i;if(id==='turboModifier')renderTurboHelp();toast(label(i)+' selected')})}
async function pair(start){if(start&&statusData.pairing)start=false;try{await post('/api/bluebridge/pair',{start});toast(start?'Pairing started':'Pairing stopped');setTimeout(refresh,250)}catch(e){toast(e.message,true)}}async function disconnectController(){if(!confirm('Disconnect this controller? Pairing and profiles will be preserved.'))return;try{await post('/api/bluebridge/controllers/disconnect');offlineManagement=false;$('controllerManagement').classList.add('hidden');$('testerBtn').classList.add('hidden');$('disconnectBtn').classList.add('hidden');$('currentController').textContent='No controller connected';$('currentState').textContent='Turn on a paired controller normally, or start pairing to add one.';toast('Controller disconnected');setTimeout(refresh,450)}catch(e){toast(e.message,true)}}async function createProfile(){const name=$('newProfile').value.trim();if(!name)return;try{await post('/api/bluebridge/profiles/create',{name});$('newProfile').value='';profileData=null;editorDirty=false;await refresh()}catch(e){toast(e.message,true)}}async function activateCurrent(){try{await post('/api/bluebridge/profiles/select',{index:currentProfile});toast('Profile activated');setTimeout(refresh,300)}catch(e){toast(e.message,true)}}async function duplicateCurrent(){const name=prompt('Name for duplicated profile',(profileData?.name||'Profile')+' Copy');if(!name)return;try{await post('/api/bluebridge/profiles/duplicate',{index:currentProfile,name});profileData=null;editorDirty=false;await refresh()}catch(e){toast(e.message,true)}}async function deleteCurrent(){if(currentProfile===0||!confirm('Delete this profile?'))return;try{await post('/api/bluebridge/profiles/delete',{index:currentProfile});currentProfile=0;profileData=null;editorDirty=false;await refresh()}catch(e){toast(e.message,true)}}
function openPaired(){showPage('paired');renderPaired()}function openBlocked(){if(!statusData.capabilities?.device_blacklist){toast('Blocked device management requires newer BlueBridge firmware',true);return}showPage('blocked');renderBlocked()}function renderPaired(){const root=$('pairedList');if(!root)return;root.innerHTML='';const q=($('controllerSearch')?.value||'').toLowerCase();const list=(controllersData.controllers||[]).filter(c=>!q||String(c.name).toLowerCase().includes(q)||String(c.bluetooth_id||'').toLowerCase().includes(q));$('pairedCount').textContent=list.length+' paired controller'+(list.length===1?'':'s');for(const c of list){const r=document.createElement('div');r.className='paired-row'+(c.connected?' connected':'');r.innerHTML='<div><h3></h3><div class="subtle"></div></div><div class="actions"><button class="btn small manage">Manage</button><button class="btn small rename">Rename</button><button class="btn small reset-name">Reset name</button><button class="btn small danger block">Block</button><button class="btn small danger forget">Forget</button></div>';r.querySelector('h3').textContent=c.name;r.querySelector('.subtle').textContent=(c.connected?'Connected':'Offline')+' • '+c.profiles+' profile'+(c.profiles===1?'':'s')+' • Bluetooth ID: '+(c.bluetooth_id||'-');r.querySelector('.manage').onclick=()=>manageController(c.index);const rename=r.querySelector('.rename'),reset=r.querySelector('.reset-name'),block=r.querySelector('.block');rename.disabled=!statusData.capabilities?.controller_rename;rename.title=rename.disabled?'Update firmware to rename controllers':'';reset.disabled=rename.disabled||!c.custom_name;reset.title=rename.title;rename.onclick=()=>renameController(c.index);reset.onclick=()=>renameController(c.index,true);block.disabled=!statusData.capabilities?.device_blacklist||!c.bluetooth_id;block.onclick=()=>blockController(c);r.querySelector('.forget').onclick=()=>forgetController(c.index,c.name);root.append(r)}}function renderBlocked(){const root=$('blockedList');if(!root)return;root.innerHTML='';const list=(blockedDevicesData&&blockedDevicesData.blocked_devices)||[];$('blockedCount').textContent=list.length+' blocked device'+(list.length===1?'':'s');if(!list.length){const empty=document.createElement('div');empty.className='subtle';empty.textContent='No Bluetooth devices are blocked.';root.append(empty);return}for(const d of list){const r=document.createElement('div');r.className='paired-row';r.innerHTML='<div><h3></h3><div class="subtle"></div></div><div class="actions"><button class="btn small">Unblock</button></div>';r.querySelector('h3').textContent=d.name||'Bluetooth Device';r.querySelector('.subtle').textContent='Bluetooth ID: '+(d.id||'-');r.querySelector('button').onclick=()=>unblockDevice(d);root.append(r)}}async function blockController(c){if(!confirm('Block '+c.name+'?\n\nThe controller will be forgotten and this Bluetooth ID will remain blocked until you explicitly unblock it.'))return;try{await post('/api/bluebridge/blocked-devices/block',{id:c.bluetooth_id,name:c.name});if(currentController===Number(c.index)){currentController=-1;profileData=null}await refresh();renderPaired();renderBlocked();toast('Device blocked')}catch(e){toast(e.message,true)}}async function unblockDevice(d){if(!confirm('Unblock '+(d.name||d.id)+'? This device will be allowed to pair again.'))return;try{await post('/api/bluebridge/blocked-devices/unblock',{id:d.id});blockedDevicesData=(await api('/api/bluebridge/blocked-devices')).blocked_devices||{blocked_devices:[]};renderBlocked();toast('Device unblocked')}catch(e){toast(e.message,true)}}async function manageController(index){if(profileSaving)return;editorDirty=false;try{const c=controllerByIndex(index);await post('/api/bluebridge/controllers/select',{index});currentController=Number(index);offlineManagement=!!(c&&!c.connected);currentProfile=-1;profileData=null;await loadProfiles(true);showPage('overview');renderAll()}catch(e){toast(e.message,true)}}async function forgetController(index,name){if(!confirm('Forget '+name+' and delete its BlueBridge profiles?'))return;try{await post('/api/bluebridge/controllers/forget',{index});if(currentController===Number(index)){currentController=-1;profileData=null}await refresh();renderPaired()}catch(e){toast(e.message,true)}}
function applyTesterCapabilities(){const c=testerOutput()?{dpad:true,left_trigger:true,right_trigger:true,left_stick:true,right_stick:true}:capabilities();$('testDpad').parentElement.classList.toggle('hidden',!c.dpad);$('testLT').parentElement.classList.toggle('hidden',!c.left_trigger);$('testRT').parentElement.classList.toggle('hidden',!c.right_trigger);$('testLeft').parentElement.classList.toggle('hidden',!c.left_stick);$('testRight').parentElement.classList.toggle('hidden',!c.right_stick)}async function openTester(){const connected=controllerByIndex(controllersData.connected_index);if(!connected)return;try{if(currentController!==Number(connected.index)){await post('/api/bluebridge/controllers/select',{index:connected.index});currentController=Number(connected.index);await loadProfiles(true)}$('testerName').textContent=connected.name;$('testerView').value='raw';$('testerView').querySelector('[value=output]').disabled=!statusData.capabilities?.remapped_tester;$('testerView').title=statusData.capabilities?.remapped_tester?'':'Update firmware to test remapped output';buildTesterButtons();applyTesterCapabilities();showPage('tester');await post('/api/bluebridge/capture/start',{mode:'TESTER'});testerTimer=setInterval(updateTester,90);await updateTester()}catch(e){toast(e.message,true)}}function buildTesterButtons(){const root=$('testerButtons');root.innerHTML='';(testerOutput()?outputLabels().map((n,i)=>({n,i})):physicalButtons()).forEach(({n,i})=>{const d=document.createElement('div');d.className='test-key';d.dataset.button=i;d.textContent=n;root.append(d)})}async function updateTester(){try{const raw=(await api('/api/bluebridge/capture/status')).capture||{};const c=testerOutput()&&raw.output?{...raw,...raw.output,dpad:[0,1,9,8,10,2,6,4,5][Number(raw.output.hat)||0]||0}:raw;if(Number(c.mode||0)===0){clearInterval(testerTimer);testerTimer=null;showPage('overview');await refresh();toast('Controller disconnected');return}for(const e of $('testerButtons').children)e.classList.toggle('on',!!(Number(c.buttons)&(1<<Number(e.dataset.button))));const d=Number(c.dpad||0),ds=[];if(d&1)ds.push('Up');if(d&2)ds.push('Down');if(d&4)ds.push('Left');if(d&8)ds.push('Right');$('testDpad').textContent=ds.join(' + ')||'Neutral';$('testLT').textContent=String(c.lt??0);$('testRT').textContent=String(c.rt??0);$('testLeft').textContent='X '+(c.x??0)+' / Y '+(c.y??0);$('testRight').textContent='X '+(c.rx??0)+' / Y '+(c.ry??0);$('testBattery').textContent=c.battery_supported?(Number(c.battery_percent||0)+'%'):'Unavailable';$('rumbleBtn').disabled=!c.rumble_supported;$('rumbleStatus').textContent=c.rumble_supported?'Rumble supported':'Rumble is not available for this controller'}catch(e){clearInterval(testerTimer);testerTimer=null;toast(e.message,true)}}async function closeTester(){clearInterval(testerTimer);testerTimer=null;try{await post('/api/bluebridge/capture/stop')}catch(_){}showPage('overview');refresh()}async function testRumble(){try{await post('/api/bluebridge/rumble',{strength:Number($('rumbleStrength').value),duration:500});toast('Rumble test started')}catch(e){toast(e.message,true)}}
async function exportConfig(){try{const r=await fetch('/api/bluebridge/config/export');if(!r.ok)throw new Error(await r.text());const b=await r.blob(),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='MC-BlueBridge-Backup.bbconfig';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}catch(e){toast(e.message,true)}}async function resetConfiguration(){if(!confirm('Reset MC BlueBridge configuration?\n\nThis restores default settings and forgets all paired controllers. This cannot be undone unless you exported a backup.'))return;try{await post('/api/bluebridge/config/reset');profileData=null;editorDirty=false;currentController=-1;currentProfile=-1;toast('BlueBridge configuration reset');await refresh();renderFirmware()}catch(e){toast(e.message,true)}}$('importFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const r=await fetch('/api/bluebridge/config/import',{method:'POST',headers:{'Content-Type':'application/json'},body:await f.text()}),j=await r.json();if(!r.ok||j.ok===false)throw new Error(j.message||'Import failed');toast('Configuration imported');profileData=null;editorDirty=false;await refresh()}catch(e){toast(e.message,true)}finally{e.target.value=''}};document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.tabpage').forEach(x=>x.classList.remove('active'));b.classList.add('active');$(b.dataset.tab).classList.add('active')});window.addEventListener('beforeunload',()=>{if(testerTimer)navigator.sendBeacon('/api/bluebridge/capture/stop','{}')});refresh();setInterval(()=>{if(document.visibilityState==='visible'&&!profileSaving&&!testerTimer&&!$('captureModal').classList.contains('show'))refresh()},4000);

function renderAdapterName() {
  const supported=!!statusData.capabilities?.adapter_rename;
  $('adapterName').textContent=statusData.adapter_name||'MC BlueBridge adapter';
  $('adapterRenameBtn').disabled=!statusData.detected||!supported;
  $('adapterResetNameBtn').disabled=!statusData.detected||!supported||!statusData.adapter_custom_name;
  $('adapterNameHelp').textContent=supported?'The name is saved on this adapter. Changing it reconnects USB.':'Adapter naming requires newer BlueBridge firmware.';
}
async function renameAdapter(reset=false) {
  if(!statusData.capabilities?.adapter_rename)return;
  const name=reset?'':prompt('Adapter name (clear to restore MC BlueBridge adapter)',statusData.adapter_custom_name||'');
  if(name===null)return;
  const clean=name.trim();
  if(new TextEncoder().encode(clean).length>31||/[|\r\n]/.test(clean)){toast('Adapter name must be 31 bytes or fewer and contain no line breaks or |',true);return;}
  try{await post('/api/bluebridge/adapter/rename',{name:clean});await refresh();renderAdapterName();toast(reset?'Adapter name reset':'Adapter name saved');}catch(e){toast(e.message,true);}
}

function renderControllerMode(){
  const supported=adapterFeature('multi_controller_mode')&&typeof statusData.multi_controller==='boolean',multi=!!statusData.multi_controller;
  $('controllerModePanel').classList.toggle('hidden',!supported);
  $('controllerMode').value=(statusData.multi_controller_enabled??multi)?'1':'0';
  $('multiControllerSelection').classList.toggle('hidden',!supported||!multi);
  const sel=$('liveController');sel.innerHTML='';
  for(const c of controllersData.controllers||[])if(c.connected)sel.append(new Option(c.name,c.index));
  sel.value=String(currentController);sel.disabled=!sel.options.length;
  $('outputMode').disabled=!isLiteAdapter()&&multi&&!statusData.capabilities?.controller_output_override;
  $('misterSettings').classList.toggle('hidden',multi||Number(statusData.output_mode)!==1);
  $('pairBtn').classList.remove('hidden');
  $('pairBtn').disabled=!statusData.pairing&&(controllersData.controllers||[]).filter(c=>c.connected).length>=Number(statusData.max_connected||1);
  $('pairBtn').textContent=statusData.pairing?'Stop Pairing':'Start Pairing';
}

async function controllerModeChanged(){const enabled=$('controllerMode').value==='1';if(!confirm('Change controller mode? The adapter will restart and connected controllers will disconnect. Saved profiles are preserved.')){$('controllerMode').value=(statusData.multi_controller_enabled??statusData.multi_controller)?'1':'0';return;}try{await post('/api/bluebridge/mode',{multi_controller:enabled});profileData=null;currentProfile=-1;editorDirty=false;toast('Adapter restarting');setTimeout(refresh,2000);}catch(e){$('controllerMode').value=(statusData.multi_controller_enabled??statusData.multi_controller)?'1':'0';toast(e.message,true);}}

async function selectLiveController(value){if(profileSaving)return;try{await post('/api/bluebridge/controllers/select',{index:Number(value)});currentController=Number(value);currentProfile=-1;profileData=null;editorDirty=false;offlineManagement=false;await refresh();}catch(e){toast(e.message,true);}}

async function closeManagedController(){if(profileSaving)return;editorDirty=false;if(!offlineManagement||isSelectedLive())return;try{controllersData=(await api('/api/bluebridge/controllers')).controllers||{controllers:[]};if(isSelectedLive()){renderAll();return}offlineManagement=false;currentController=-1;currentProfile=-1;profilesData=null;profileData=null;$('controllerManagement').classList.add('hidden');const connected=controllerByIndex(controllersData.connected_index);if(connected){await post('/api/bluebridge/controllers/select',{index:connected.index});currentController=Number(connected.index)}await refresh()}catch(e){toast(e.message,true)}}

let diagnosticsBusy=false,diagnosticsRefreshing=false,diagnosticsTimer=null;
function renderDiagnostics(data){
  const active=!!data.capturing;
  $('diagnosticsStart').disabled=active||diagnosticsBusy||!usbBridge.port;
  $('diagnosticsStop').disabled=!active||diagnosticsBusy;
  $('diagnosticsDownload').disabled=diagnosticsBusy||!usbBridge.adapterId;
  $('diagnosticsBadge').textContent=active?'— Capturing':'';
  $('diagnosticsState').textContent=(active?'Capturing':'Capture stopped')+' · '+(data.event_count||0)+' events'+(data.error?' · '+data.error:'');
  $('diagnosticsDetails').textContent=JSON.stringify({connections:data.connections||[],last_failure:data.last_failure||null},null,2);
}
async function refreshDiagnostics(){
  if(diagnosticsBusy||diagnosticsRefreshing||!usbBridge.adapterId||!$('diagnosticsPanel').open)return;
  diagnosticsRefreshing=true;
  const adapter=usbBridge.adapterId;
  try{const result=await api('/api/bluebridge/diagnostics');if(usbBridge.adapterId===adapter){renderDiagnostics(result.diagnostics||{});}}
  catch(e){if(usbBridge.adapterId===adapter)$('diagnosticsState').textContent=e.message;}
  finally{diagnosticsRefreshing=false;}
}
function diagnosticsToggled(){
  if(diagnosticsTimer){clearInterval(diagnosticsTimer);diagnosticsTimer=null;}
  if($('diagnosticsPanel').open){refreshDiagnostics();diagnosticsTimer=setInterval(()=>{if(document.visibilityState==='visible')refreshDiagnostics();},2000);}
}
async function setDiagnosticsCapture(start){
  if(diagnosticsBusy||!usbBridge.adapterId)return;
  diagnosticsBusy=true;
  $('diagnosticsStart').disabled=$('diagnosticsStop').disabled=$('diagnosticsDownload').disabled=true;
  try{const result=await post('/api/bluebridge/diagnostics/'+(start?'start':'stop'));renderDiagnostics(result.diagnostics||{});}
  catch(e){toast(e.message,true);}
  finally{diagnosticsBusy=false;await refreshDiagnostics();}
}
async function downloadDiagnostics(){
  if(diagnosticsBusy||!usbBridge.adapterId)return;
  diagnosticsBusy=true;
  $('diagnosticsDownload').disabled=true;
  $('diagnosticsState').textContent='Preparing diagnostic download…';
  try{
    const result=await api('/api/bluebridge/diagnostics/report');
    const url=URL.createObjectURL(new Blob([JSON.stringify(result.report,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='BlueBridge-Diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){toast(e.message,true);}
  finally{diagnosticsBusy=false;await refreshDiagnostics();}
}

// BLUEBRIDGE_TOUCH_MOUSE
function selectedDS4(){
  if(!statusData.detected)return null;
  const controller=selectedController() || controllerByIndex(controllersData.connected_index);
  return Number(controller?.kind)===4?controller:null;
}
function renderControllerTabs() {
  const tabs=[...$('controllerTabs').querySelectorAll('.tab')];
  const hasProfile=!!profileData;
  $('profileEditorHeader').classList.toggle('hidden',!hasProfile);
  for(const tab of tabs) {
    const id=tab.dataset.tab;
    if(id==='touchMousePanel'||id==='lightbarPanel')continue;
    const limited=(id==='analog'&&!adapterFeature('profile_tuning')) ||
      (id==='turbo'&&(!adapterFeature('turbo')||statusData.multi_controller)) ||
      (id==='macros'&&(!adapterFeature('macros')||statusData.multi_controller));
    tab.classList.toggle('hidden',!hasProfile||limited);
    $(id).classList.toggle('hidden',!hasProfile||limited);
  }
  const available=tabs.filter(tab=>!tab.classList.contains('hidden'));
  $('editor').classList.toggle('hidden',!available.length);
  if(available.length&&!available.some(tab=>tab.classList.contains('active')))available[0].click();
}
function setDS4TabVisible(name, visible) {
  const tab=$(name+'Tab');
  if (!visible && tab.classList.contains('active'))
    document.querySelector('.tab[data-tab="mapping"]').click();
  tab.classList.toggle('hidden',!visible);
  $(name+'Panel').classList.toggle('hidden',!visible);
}
let ds4Selection='',touchMouseSaving=false,touchMouseDirty=false;
function renderDS4Settings(){
  const controller=selectedDS4();
  const key=controller?JSON.stringify([usbBridge.adapterId,controller.index,controller.id]):'';
  if(key!==ds4Selection){
    ds4Selection=key;
    touchMouseDirty=lightbarPaletteDirty=lightbarControllerDirty=false;
  }
  renderLightbar();
  renderTouchMouse();
}
function renderTouchMouse(){
  const supported=!!selectedDS4()&&!!statusData.capabilities?.touch_mouse;
  setDS4TabVisible('touchMouse',supported);
  renderDS4Gyro();
  const data=statusData.touch_mouse;
  $('touchMouseSave').disabled=!supported||!data||touchMouseSaving||(statusData.capabilities?.ds4_gyro&&!statusData.ds4_aim);
  if(!supported)return;
  if(!data){$('touchMouseEnabled').disabled=true;$('touchMouseStatus').textContent='Unable to read mouse settings. Refresh to retry.';return;}
  if(!touchMouseSaving&&!touchMouseDirty) $('touchMouseEnabled').checked=!!data.enabled;
  const eligible=!statusData.multi_controller&&Number(statusData.output_mode)===1&&data.available;
  $('touchMouseEnabled').disabled=touchMouseSaving;
  $('touchMouseStatus').textContent=!eligible
    ? 'Mouse output requires single-controller MiSTer mode. Your saved choice is retained.'
    : data.enabled!==data.active
      ? 'Setting saved. Waiting for the adapter to restart.'
      : data.active?'Mouse output is active. Exit Controller Tester to use it.':'Mouse output is off.';
}
async function saveTouchMouse(){
  if(touchMouseSaving||!selectedDS4()||!statusData.touch_mouse)return;
  touchMouseSaving=true;
  $('touchMouseSave').disabled=true;
  $('touchMouseEnabled').disabled=true;
  try{
    const payload=pointerPayload();
    const result=await post('/api/bluebridge/touch-mouse',payload);
    if(payload.ds4_aim)statusData.ds4_aim=payload.ds4_aim;
    touchMouseDirty=false;
    if(statusData.touch_mouse)statusData.touch_mouse.enabled=payload.enabled;
    toast(result.mouse?.restart_required?'Mouse setting saved. Adapter restarting…':'Mouse setting saved.');
    setTimeout(refresh,1500);
  }catch(e){toast(e.message,true);}
  finally{touchMouseSaving=false;renderTouchMouse();}
}

// BLUEBRIDGE_DS4_GYRO
function renderDS4Gyro(){
  const supported=!!selectedDS4()&&!!statusData.capabilities?.ds4_gyro,aim=statusData.ds4_aim;
  $('ds4GyroPanel').classList.toggle('hidden',!supported);
  $('ds4GyroPanel').disabled=!supported||!aim||touchMouseSaving;
  if(!supported||!aim||touchMouseDirty||touchMouseSaving)return;
  $('ds4GyroEnabled').checked=!!aim.enabled;$('ds4GyroSensitivity').value=String(aim.sensitivity);
  $('ds4GyroActivation').value=String(aim.activation);
  $('ds4GyroInvertX').checked=!!(aim.flags&1);$('ds4GyroInvertY').checked=!!(aim.flags&2);$('ds4GyroFire').checked=!!(aim.flags&4);
  const labels=['Cross','Circle','Square','Triangle','L1','R1','L2','R2','Share','Options','L3','R3','PS','Touchpad click'];
  $('ds4GyroPause').replaceChildren(new Option('None',255),...labels.map((name,i)=>new Option(name,i)));
  $('ds4GyroPause').value=String(aim.pause_button);
}
function pointerPayload(){
  const payload={enabled:$('touchMouseEnabled').checked};
  if(statusData.capabilities?.ds4_gyro){
    if(!statusData.ds4_aim)throw Error('Unable to read DS4 gyro settings. Refresh before saving.');
    const sensitivity=Number($('ds4GyroSensitivity').value);
    if(!Number.isInteger(sensitivity)||sensitivity<1||sensitivity>200)throw Error('Choose a whole-number sensitivity from 1 to 200%.');
    payload.ds4_aim={enabled:$('ds4GyroEnabled').checked,sensitivity,
      activation:Number($('ds4GyroActivation').value),pause_button:Number($('ds4GyroPause').value),
      flags:($('ds4GyroInvertX').checked?1:0)|($('ds4GyroInvertY').checked?2:0)|($('ds4GyroFire').checked?4:0)};
  }
  return payload;
}
$('ds4GyroPanel').addEventListener('input',()=>touchMouseDirty=true);
$('ds4GyroPanel').addEventListener('change',()=>touchMouseDirty=true);

// BLUEBRIDGE_DS4_LIGHTBAR
let lightbarSaving=false,lightbarPaletteDirty=false,lightbarControllerDirty=false,lightbarAdapter='',lightbarControllerId='';
function lightbarHex(rgb){return '#'+rgb.map(v=>Number(v).toString(16).padStart(2,'0')).join('');}
function lightbarRGB(hex){if(!/^#[0-9a-f]{6}$/i.test(hex))throw Error('Choose a valid colour.');return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function lightbarThemeChanged(){
  const theme=Number($('lightbarTheme').value),colours={1:['#000040','#402000'],2:['#400000','#004000']}[theme];
  if(colours){$('lightbarP1').value=colours[0];$('lightbarP2').value=colours[1];}
  lightbarPaletteDirty=true;
}
function lightbarColourChanged(player){if(player<2)$('lightbarTheme').value='0';lightbarPaletteDirty=true;}
function renderLightbar(){
  if(lightbarAdapter!==usbBridge.adapterId){lightbarAdapter=usbBridge.adapterId;lightbarPaletteDirty=lightbarControllerDirty=false;lightbarControllerId='';}
  const supported=!!selectedDS4()&&!!statusData.capabilities?.ds4_lightbar,data=statusData.lightbar;
  setDS4TabVisible('lightbar',supported);
  $('lightbarDefaults').disabled=!supported||!data||lightbarSaving;
  if(!supported)return;
  if(!data){$('lightbarStatus').textContent='Unable to read light-bar settings. Refresh to retry.';$('lightbarController').classList.add('hidden');return;}
  if(!lightbarPaletteDirty&&!lightbarSaving){$('lightbarTheme').value=String(data.theme);data.players.forEach((rgb,i)=>$('lightbarP'+(i+1)).value=lightbarHex(rgb));}
  const c=selectedDS4(),choice=c&&data.controllers.find(x=>Number(x.index)===Number(c.index)&&Number(x.id)===Number(c.id));
  const key=c?String(c.id)+':'+c.index:'';
  if(key!==lightbarControllerId){lightbarControllerId=key;lightbarControllerDirty=false;}
  const ds4=Number(c?.kind)===4;
  $('lightbarController').classList.toggle('hidden',!ds4||!choice);
  $('lightbarController').disabled=lightbarSaving||!choice;
  if(ds4&&choice){
    $('lightbarControllerName').textContent=c.name+' colour';
    if(!lightbarControllerDirty&&!lightbarSaving){$('lightbarPlayer').value=String(choice.player);$('lightbarCustom').checked=!!choice.custom_enabled;$('lightbarCustomColour').value=lightbarHex(choice.rgb);}
    $('lightbarCustomColour').disabled=!$('lightbarCustom').checked||lightbarSaving;
    $('lightbarPlayer').disabled=$('lightbarCustom').checked||lightbarSaving;
    $('lightbarControllerStatus').textContent=c.connected?'Connected on BlueBridge slot '+(Number(c.slot)+1)+'.':'Saved choice will apply when this DS4 connects.';
  }
  $('lightbarStatus').textContent=lightbarPaletteDirty||lightbarControllerDirty?'Unsaved colour changes.':'Colours are saved on the adapter.';
}
async function saveLightbarPalette(){
  if(lightbarSaving||!selectedDS4())return;lightbarSaving=true;renderLightbar();
  try{
    const result=await post('/api/bluebridge/lightbar/palette',{theme:Number($('lightbarTheme').value),players:[1,2,3,4].map(i=>lightbarRGB($('lightbarP'+i).value))});
    statusData.lightbar=result.lightbar;lightbarPaletteDirty=false;toast('Theme and colours saved.');
  }catch(e){toast(e.message,true);}finally{lightbarSaving=false;renderLightbar();}
}
async function saveLightbarController(){
  if(lightbarSaving)return;const c=selectedDS4();if(!c)return;
  lightbarSaving=true;renderLightbar();
  try{
    const result=await post('/api/bluebridge/lightbar/controller',{index:Number(c.index),id:Number(c.id),player:Number($('lightbarPlayer').value),custom_enabled:$('lightbarCustom').checked,rgb:lightbarRGB($('lightbarCustomColour').value)});
    statusData.lightbar=result.lightbar;lightbarControllerDirty=false;toast('Controller colour saved.');
  }catch(e){toast(e.message,true);}finally{lightbarSaving=false;renderLightbar();}
}

// BLUEBRIDGE_DS4_RIGHT_CLICK_V1
let ds4RightClickDirty=false,ds4RightClickSaving=false,ds4RightClickSelection='';
function renderDS4RightClick(){
  const controller=selectedDS4();
  const key=JSON.stringify([usbBridge.adapterId,controller?.index,controller?.id]);
  if(key!==ds4RightClickSelection){ds4RightClickSelection=key;ds4RightClickDirty=false;}
  const supported=!!controller&&!!statusData.capabilities?.ds4_right_click;
  const data=statusData.ds4_mouse;
  $('ds4RightClickSection').classList.toggle('hidden',!supported);
  $('ds4RightClickEnabled').disabled=!supported||!data||ds4RightClickSaving;
  $('ds4RightClickSave').disabled=!supported||!data||ds4RightClickSaving;
  if(!supported)return;
  if(!data){$('ds4RightClickStatus').textContent='Unable to read right-click setting. Refresh to retry.';return;}
  if(!ds4RightClickDirty&&!ds4RightClickSaving)$('ds4RightClickEnabled').checked=!!data.right_click;
  $('ds4RightClickStatus').textContent=data.right_click?'Right-click is enabled.':'Right-click is off; the whole touchpad clicks left.';
}
async function saveDS4RightClick(){
  if(ds4RightClickSaving||!selectedDS4()||!statusData.ds4_mouse)return;
  const adapter=usbBridge.adapterId;
  ds4RightClickSaving=true;renderDS4RightClick();
  try{
    const result=await post('/api/bluebridge/ds4-mouse',{right_click:$('ds4RightClickEnabled').checked});
    if(usbBridge.adapterId!==adapter)return;
    statusData.ds4_mouse=result.settings;ds4RightClickDirty=false;
    toast('Right-click option saved. Release any held click to use the new setting.');
  }catch(e){toast(e.message,true);}finally{ds4RightClickSaving=false;renderDS4RightClick();}
}
