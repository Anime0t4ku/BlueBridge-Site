'use strict';
const blueBridgeUSBFilters=[{usbVendorId:0x2e8a,usbProductId:0x10b1},{usbVendorId:0x2e8a,usbProductId:0x10c6},{usbVendorId:0x2e8a,usbProductId:0x10b2},{usbVendorId:0x2e8a,usbProductId:0x10b3},{usbVendorId:0x0f0d,usbProductId:0x0092},{usbVendorId:0x054c,usbProductId:0x0ce6},{usbVendorId:0x045e,usbProductId:0x028e},...Array.from({length:4096},(_,i)=>({usbVendorId:0x2e8a,usbProductId:0xb000+i}))];
function isBlueBridgePort(port){const info=port.getInfo();return blueBridgeUSBFilters.some(f=>f.usbVendorId===info.usbVendorId&&f.usbProductId===info.usbProductId);}
function chooseBlueBridgePort(){return navigator.serial.requestPort({filters:blueBridgeUSBFilters});}

class BlueBridgeUSB {
  constructor() {
    this.port = null; this.reader = null; this.writer = null; this.readTask = null;
    this.rx = ''; this.counter = 0; this.pending = new Map(); this.queue = Promise.resolve();
    this.closing = false; this.hello = {}; this.manualDisconnect = false; this.recovery = null; this.adapterId = ''; this.lastStatus = {};
    this.transport = 'usb'; this.lastDevice = null; this.sendChain = Promise.resolve();
  }
  exclusive(work) {
    const result = this.queue.then(work); this.queue = result.catch(() => {}); return result;
  }
  async open(port, expectedId='') {
    if (this.port) await this.close();
    await port.open({baudRate:115200, bufferSize:65536});
    this.port = port; this.transport = 'usb'; this.closing = false; this.rx = ''; this.sendChain = Promise.resolve();
    try { await port.setSignals({dataTerminalReady:true, requestToSend:true}); } catch (_) {}
    this.writer = port.writable.getWriter(); this.reader = port.readable.getReader();
    this.readTask = this.readLoop(port, this.reader);
    await this.greet(expectedId);
    this.lastPort = port; this.lastDevice = null;
    document.dispatchEvent(new Event('bluebridge-usb-change'));
  }
  async openBLE(device, expectedId='') {
    if (this.port) await this.close();
    const link = new BlueBridgeBLELink(device), decoder = new TextDecoder();
    link.onData = bytes => { try { this.receive(decoder.decode(bytes,{stream:true})); } catch (error) { this.rx = ''; this.failPending(error); } };
    link.onClose = () => this.linkClosed(link);
    await link.open();
    this.port = link; this.transport = 'ble'; this.closing = false; this.rx = ''; this.sendChain = Promise.resolve();
    this.writer = {write:bytes => link.write(bytes)};
    await this.greet(expectedId);
    this.lastDevice = device; this.lastPort = null;
    document.dispatchEvent(new Event('bluebridge-usb-change'));
  }
  async greet(expectedId) {
    try {
      this.hello = await this.json('HELLO');
      if (!BlueBridgeAdapter.identity(this.hello)) throw new Error('The selected device is not a compatible MC BlueBridge adapter');
    } catch (error) { await this.close(); throw error; }
    if(expectedId&&this.hello.adapter_id!==expectedId){await this.close();throw new Error('Select the same MC BlueBridge adapter to reconnect');}
    this.adapterId = this.hello.adapter_id || '';
  }
  receive(text) {
    this.rx += text;
    if (this.rx.length > 1024 * 1024) throw new Error('Invalid response from BlueBridge');
    let end;
    while ((end = this.rx.indexOf('\n')) >= 0) {
      const line = this.rx.slice(0,end).replace(/\r$/,''); this.rx = this.rx.slice(end+1);
      const match = /^BB1\|([^|]+)\|([^|]+)(?:\|([\s\S]*))?$/.exec(line);
      if (match) this.pending.get(match[1])?.receive(match[2],match[3] || '');
    }
  }
  linkClosed(link) {
    if (this.port !== link || this.closing) return;
    this.failPending(new Error('MC BlueBridge disconnected'));
    this.port = null; this.writer = null; this.rx = '';
    if(!this.manualDisconnect&&!this.reenumerating)usbError('The Bluetooth connection closed. MC BlueBridge can only be reached over Bluetooth while no controller is connected.');
    document.dispatchEvent(new Event('bluebridge-usb-change'));
  }
  async readLoop(port, reader) {
    const decoder = new TextDecoder();
    try {
      while (!this.closing && this.port === port) {
        const {value,done} = await reader.read(); if (done) break;
        this.receive(decoder.decode(value,{stream:true}));
      }
    } catch (error) { this.failPending(error); }
    finally {
      reader.releaseLock();
      if (this.reader === reader) this.reader = null;
      if (this.port === port && !this.closing) {
        this.failPending(new Error('MC BlueBridge disconnected'));
        if (this.writer) { this.writer.releaseLock(); this.writer = null; }
        this.port = null; try { await port.close(); } catch (_) {}
        if(!this.manualDisconnect&&!this.reenumerating)this.recoverConnection().catch(error=>usbError(error.message));
        else document.dispatchEvent(new Event('bluebridge-usb-change'));
      }
    }
  }
  failPending(error) { for (const entry of this.pending.values()) entry.reject(error); }
  async close() {
    this.closing = true; this.failPending(new Error('MC BlueBridge disconnected'));
    const port = this.port;
    if (this.transport === 'ble') {
      this.port = null; this.writer = null; this.rx = '';
      if (port) { try { await port.close(); } catch (_) {} }
      document.dispatchEvent(new Event('bluebridge-usb-change'));
      return;
    }
    if (this.reader) { try { await this.reader.cancel(); } catch (_) {} }
    if (this.readTask) { try { await this.readTask; } catch (_) {} }
    if (this.writer) { try { this.writer.releaseLock(); } catch (_) {} this.writer = null; }
    this.port = null; this.rx = ''; if (port) { try { await port.close(); } catch (_) {} }
    document.dispatchEvent(new Event('bluebridge-usb-change'));
  }
  request(command,args=[],timeout=2500,consume=null) {
    if (!this.port || !this.writer) return Promise.reject(new Error('Connect your MC BlueBridge adapter via USB or Bluetooth to continue'));
    const id = String(++this.counter), ble = this.transport === 'ble';
    // Bluetooth is slower and the adapter runs one Bluetooth command at a time: send in turn.
    if (ble) timeout *= 3;
    let send;
    const response = new Promise((resolve,reject) => {
      let timer;
      const finish = (error,value) => { clearTimeout(timer); this.pending.delete(id); error ? reject(error) : resolve(value); };
      this.pending.set(id,{reject:error=>finish(error),receive:(status,payload)=>{
        if(['HELLO','STATUS','MODE_GET','BT_DIAGNOSTICS','HID_DIAGNOSTICS','CONTROLLERS','BLOCKED_DEVICES'].includes(command)) recordUSBDiagnostic(this.adapterId,'rx','BB1|'+id+'|'+status+'|'+payload);
        try {
          if (status === 'ERR') throw new Error(payload || 'BlueBridge command failed');
          if (consume) { const result=consume(status,payload); if (result !== undefined) finish(null,result); }
          else if (status === 'OK') finish(null,payload);
          else throw new Error('Unexpected BlueBridge response');
        } catch (error) { finish(error); }
      }});
      const fields=['BB1',id,command,...args.map(x=>String(x).replace(/[\r\n]/g,' '))];
      send = () => {
        if (!this.pending.has(id)) return;
        if (!this.writer) return finish(new Error('MC BlueBridge disconnected'));
        timer = setTimeout(() => finish(new Error('BlueBridge did not respond')),timeout);
        if(['HELLO','STATUS','MODE_GET','BT_DIAGNOSTICS','HID_DIAGNOSTICS','CONTROLLERS','BLOCKED_DEVICES'].includes(command)) recordUSBDiagnostic(this.adapterId,'tx',fields.join('|'));
        this.writer.write(new TextEncoder().encode(fields.join('|')+'\n')).catch(error=>finish(error));
      };
    });
    if (ble) { const done = response.catch(() => {}); this.sendChain = this.sendChain.then(() => { send(); return done; }); }
    else send();
    return response;
  }
  async json(command,args=[]) {
    const payload=await this.request(command,args);
    if (!payload) return {};
    try { return JSON.parse(payload); } catch (_) { return {value:payload}; }
  }
  async recoverConnection() {
    if(this.recovery)return this.recovery;
    // A Bluetooth link also closes on purpose when a controller connects: only the flows
    // that restart the adapter reconnect it, through reconnectAdapter().
    if(this.manualDisconnect||!this.lastPort||this.transport==='ble')return;
    this.reenumerating=true;
    document.dispatchEvent(new Event('bluebridge-usb-change'));
    this.recovery=(async()=>{
      try {
        await reconnectAdapter();
        profileData=null;currentController=-1;currentProfile=-1;
        setTimeout(()=>refresh(),0);
      } finally {
        this.reenumerating=false;this.recovery=null;
        document.dispatchEvent(new Event('bluebridge-usb-change'));
      }
    })();
    return this.recovery;
  }
  async status() {
    if(this.recovery)await this.recovery;
    for(let attempt=0;attempt<2;attempt++) {
      if (!this.port) return {detected:false,connected:false,message:'Connect your MC BlueBridge adapter via USB or Bluetooth to continue'};
      try {
        const hello=await this.json('HELLO'),status=await this.json('STATUS');
        if(!BlueBridgeAdapter.identity(hello))throw new Error('The selected device is not a compatible MC BlueBridge adapter');
        this.hello=hello;
        this.lastStatus={...status,hardware:hello.hardware,firmware_id:hello.firmware_id,edition:BlueBridgeAdapter.identity(hello)?.edition||'',max_remembered_controllers:hello.max_remembered_controllers??8,detected:true,port:this.transport==='ble'?'Bluetooth':'USB',serial:hello.adapter_id||'',usb_product:hello.adapter_name||'MC BlueBridge adapter',adapter_id:hello.adapter_id||'',adapter_name:hello.adapter_name||'MC BlueBridge adapter',adapter_custom_name:hello.adapter_custom_name||'',protocol:hello.protocol,config_schema:hello.config_schema,capabilities:hello.capabilities||{}};
        for(const [capability,key,command] of [
          ['touch_mouse','touch_mouse','TOUCH_MOUSE_GET'],
          ['ds4_gyro','ds4_aim','DS4_AIM_GET'],
          ['ds4_right_click','ds4_mouse','DS4_MOUSE_GET'],
          ['ds4_lightbar','lightbar','LIGHTBAR_GET'],
        ]){
          if(!this.lastStatus.capabilities[capability])continue;
          try{this.lastStatus[key]=await this.json(command);}
          catch(error){this.lastStatus[key+'_error']=error.message;}
        }
        return this.lastStatus;
      } catch (error) {
        if(this.recovery){await this.recovery;continue;}
        await this.close();
        if(!attempt&&!this.manualDisconnect&&!this.reenumerating){await this.recoverConnection();continue;}
        return {detected:false,connected:false,message:error.message};
      }
    }
    return {detected:false,connected:false,message:'MC BlueBridge disconnected'};
  }
  async exportConfig() {
    let schema,size,checksum; const chunks=new Map();
    return this.request('CONFIG_EXPORT',[],8000,(status,payload)=>{
      if (status==='DATA_BEGIN') {
        const fields=payload.split('|'); if (fields.length!==3) throw new Error('Invalid BlueBridge export header');
        [schema,size,checksum]=fields.map(Number);
        if (![schema,size,checksum].every(Number.isSafeInteger) || size<0 || size>1024*1024) throw new Error('Invalid BlueBridge export header');
      } else if (status==='DATA') {
        const split=payload.indexOf('|'); if (split<0) throw new Error('Invalid BlueBridge export chunk');
        const offset=Number(payload.slice(0,split)),hex=payload.slice(split+1);
        if (!Number.isSafeInteger(offset)||offset<0||!/^([0-9a-f]{2})*$/i.test(hex)) throw new Error('Invalid BlueBridge export chunk');
        chunks.set(offset,Uint8Array.from(hex.match(/../g)||[],x=>parseInt(x,16)));
      } else if (status==='DATA_END') {
        if (schema===undefined||size===undefined||checksum===undefined) throw new Error('Incomplete BlueBridge export');
        const data=new Uint8Array(size);let written=0;
        for (const [offset,bytes] of [...chunks].sort((a,b)=>a[0]-b[0])) {
          if(offset!==written||offset+bytes.length>size) throw new Error('Invalid BlueBridge export data');
          data.set(bytes,offset);written+=bytes.length;
        }
        if(written!==size) throw new Error('Incomplete BlueBridge export data');
        return {format:'MC-BLUEBRIDGE-CONFIG-1',schema,size,checksum,data:btoa(Array.from(data,x=>String.fromCharCode(x)).join(''))};
      } else throw new Error('Unexpected BlueBridge export response');
    });
  }
  async importConfig(packageData) {
    if(String(packageData.format||'')!=='MC-BLUEBRIDGE-CONFIG-1') throw new Error('Unsupported BlueBridge configuration file');
    const schema=integer(packageData.schema??0),size=integer(packageData.size??0),checksum=integer(packageData.checksum??0);
    const encoded=String(packageData.data||'');
    if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error('Invalid BlueBridge configuration data');
    let data; try { data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)); } catch (_) {throw new Error('Invalid BlueBridge configuration data');}
    if(data.length!==size) throw new Error('BlueBridge configuration size does not match');
    await this.request('CONFIG_IMPORT_BEGIN',[schema,size,checksum],3000);
    for(let offset=0;offset<data.length;offset+=128) await this.request('CONFIG_IMPORT_CHUNK',[offset,Array.from(data.slice(offset,offset+128),x=>x.toString(16).padStart(2,'0')).join('').toUpperCase()],3000);
    await this.request('CONFIG_IMPORT_COMMIT',[],4000);
  }
}
function integer(value) {
  if(typeof value==='number'&&Number.isFinite(value)) return Math.trunc(value);
  if(typeof value==='boolean') return Number(value);
  if(typeof value==='string'&&/^[+-]?\d+$/.test(value.trim())) return Number(value);
  throw new Error('Invalid integer value');
}
function profileName(value) {
  const name=String(value).trim();if(!/^[A-Za-z0-9 _.-]{1,23}$/.test(name)) throw new Error('Invalid profile name');return name;
}
const usbBridge=new BlueBridgeUSB();
const originalFetch=window.fetch.bind(window);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function inRange(value,min,max){return Number.isInteger(value)&&value>=min&&value<=max;}
function validColour(rgb){return Array.isArray(rgb)&&rgb.length===3&&rgb.every(channel=>inRange(channel,0,255));}

function validateUSBOutputMode(mode,allowDefault=false){
  if(BlueBridgeAdapter.isLite(usbBridge.hello)&&mode!==1&&!(allowDefault&&mode===0))throw new Error('BlueBridge Lite supports MiSTer output only');
  if(typeof mode!=='number'||!Number.isInteger(mode)||(!allowDefault&&mode===0)||mode<0||mode>7)throw new Error('Invalid output mode');
  if(mode===7&&!usbBridge.hello.capabilities?.native_xinput_modes)throw new Error('X-Input (X360) requires BlueBridge firmware v2.0.0 or later.');
  if(mode===6&&!supportsDualSense(usbBridge.hello.firmware))throw new Error('DualSense requires BlueBridge firmware v1.1.0 or later.');
}

async function dispatchBlueBridge(url,options={}) {
  const method=(options.method||'GET').toUpperCase(),path=url.pathname.replace('/api/bluebridge','');
  const payload=typeof options.body==='string'?JSON.parse(options.body||'{}'):{};
  const get=(name,fallback)=>payload[name]??fallback;
  const n=(name,fallback)=>integer(get(name,fallback));
  const b=name=>Number(Boolean(payload[name]));
  const request=(command,...args)=>usbBridge.request(command,args);
  const json=(command,...args)=>usbBridge.json(command,args);
  const result=(message='OK',extra={})=>({ok:true,type:'bluebridge',message,version:'1.5.0',...extra});
  if(BlueBridgeAdapter.isLite(usbBridge.hello)) {
    if(['/mode','/profile/tuning','/profile/macro','/controllers/output'].includes(path))
      throw new Error('This feature is not available on BlueBridge Lite');
    if(path==='/profile/map'&&n('output',-1)>=16&&n('output',-1)!==22)
      throw new Error('BlueBridge Lite supports button remapping only');
  }
  if(path.startsWith('/diagnostics'))return dispatchUSBDiagnostics(path,method);
  if(path==='/status')return result('OK',{status:await usbBridge.status()});
  if(['/mode','/adapter/rename','/controllers/rename','/pair','/forget','/controllers/disconnect','/controllers/forget','/blocked-devices/block','/blocked-devices/unblock','/profiles/create','/profiles/duplicate','/profiles/select','/profiles/delete','/profiles/rename','/profile/map','/profile/tuning','/profile/macro','/profile/mister-mapping','/profile/identity','/config/reset','/config/import'].includes(path)&&method!=='POST')throw new Error('POST required');
  if(path==='/ds4-mouse'){
    if(method!=='POST')throw new Error('POST required');
    if(!usbBridge.hello.capabilities?.ds4_right_click)throw new Error('This firmware does not support the right-click option');
    if(typeof payload.right_click!=='boolean')throw new Error('right_click must be a boolean');
    await request('DS4_MOUSE_SET',Number(payload.right_click));
    return result('Right-click option saved',{settings:await json('DS4_MOUSE_GET')});
  }
  if(path==='/controllers/model'){
    if(method!=='POST')throw new Error('POST required');
    if(usbBridge.hello.capabilities?.controller_model_override!==true)throw new Error('Controller presets require BlueBridge firmware v2.1.1 or later.');
    const {index,id,model,adapter_id}=payload;
    if(!inRange(index,0,7)||!inRange(id,0,0xffffffff)||!inRange(model,0,1))throw new Error('Invalid controller model preset');
    const checkAdapter=()=>{if(typeof adapter_id!=='string'||!adapter_id||adapter_id!==usbBridge.adapterId)throw new Error('The selected adapter changed. Select the controller again.');};
    checkAdapter();
    const current=await json('CONTROLLER_MODEL_GET',index);
    checkAdapter();
    if(Number(current.id)!==id)throw new Error('The selected controller changed. Select the controller again.');
    if(model!==0&&current.model_override_available!==true)throw new Error('Presets are only available for generic X-Input and D-Input controllers.');
    return result('Controller model saved',{settings:await json('CONTROLLER_MODEL_SET',index,id,model)});
  }
  if(path==='/controllers/output'){
    if(method!=='POST')throw new Error('POST required');
    if(!usbBridge.hello.capabilities?.controller_output_override)throw new Error('Controller output overrides require BlueBridge firmware v2.0.0 or later.');
    const {index,id,mode}=payload;
    if(!inRange(index,0,7)||!inRange(id,0,0xffffffff)||!inRange(mode,0,7))throw new Error('Invalid controller output override');
    validateUSBOutputMode(mode,true);
    return result('Output override saved',{settings:await json('CONTROLLER_OUTPUT_SET',index,id,mode)});
  }
  if(path==='/touch-mouse'){
    if(method!=='POST')throw new Error('POST required');
    if(!usbBridge.hello.capabilities?.touch_mouse)throw new Error('This firmware does not support touchpad mouse output');
    if(typeof payload.enabled!=='boolean')throw new Error('Invalid mouse setting');
    const aim=payload.ds4_aim;
    async function savePointer(command,...args){
      return usbReenumeration(()=>json(command,...args));
    }
    if(!aim)return result('Mouse setting saved',{mouse:await savePointer('TOUCH_MOUSE_SET',Number(payload.enabled))});
    if(!usbBridge.hello.capabilities?.ds4_gyro)throw new Error('This firmware does not support DS4 gyro');
    if(typeof aim.enabled!=='boolean'||!inRange(aim.sensitivity,1,200)||!inRange(aim.activation,0,2)||
       !inRange(aim.flags,0,7)||!(inRange(aim.pause_button,0,13)||aim.pause_button===255)){
      throw new Error('Invalid DS4 gyro settings');
    }
    const mouse=await savePointer('DS4_AIM_SET',Number(aim.enabled),aim.sensitivity,aim.activation,aim.flags,aim.pause_button,Number(payload.enabled));
    return result('Mouse setting saved',{mouse});
  }
  if(path==='/lightbar/palette'||path==='/lightbar/controller'){
    if(method!=='POST')throw new Error('POST required');
    if(!usbBridge.hello.capabilities?.ds4_lightbar)throw new Error('This firmware does not support DS4 light bar settings');
    if(path==='/lightbar/palette'){
      const {theme,players}=payload;
      if(!inRange(theme,0,2)||!Array.isArray(players)||players.length!==4||!players.every(validColour)){
        throw new Error('Invalid light bar palette');
      }
      await request('LIGHTBAR_PALETTE_SET',theme,...players.flat());
    }else{
      const {index,id,player,custom_enabled,rgb}=payload;
      if(!inRange(index,0,7)||!inRange(id,0,0xffffffff)||!inRange(player,0,4)||typeof custom_enabled!=='boolean'||!validColour(rgb)){
        throw new Error('Invalid controller light bar settings');
      }
      await request('LIGHTBAR_SET',index,id,player,Number(custom_enabled),...rgb);
    }
    return result('Colours saved',{lightbar:await json('LIGHTBAR_GET')});
  }
  if(path==='/mode'){
    if(method!=='POST')throw new Error('POST required');
    if(typeof payload.multi_controller!=='boolean')throw new Error('Invalid controller mode');
    if(!usbBridge.hello.capabilities?.multi_controller_mode)throw new Error('Controller mode requires newer BlueBridge firmware');
    const enabled=payload.multi_controller;
    usbBridge.reenumerating=true;
    try{
      await request('MODE_SET',Number(enabled));
      await delay(750);
      await usbBridge.close();
      await reconnectAdapter();
      const mode=await json('MODE_GET');
      if(mode.multi_controller!==enabled)throw new Error('Controller mode change could not be verified');
      return result('Controller mode updated');
    }finally{usbBridge.reenumerating=false;document.dispatchEvent(new Event('bluebridge-usb-change'));}
  }
  if(path==='/controllers')return result('OK',{controllers:await json('CONTROLLERS')});
  if(path==='/blocked-devices')return result('OK',{blocked_devices:await json('BLOCKED_DEVICES')});
  if(path==='/blocked-devices/block'){if(!usbBridge.hello.capabilities?.device_blacklist)throw new Error('Blocked device management requires newer BlueBridge firmware');await request('DEVICE_BLOCK',String(get('id','')),String(get('name','Bluetooth Device')).replace(/[|\r\n]/g,' ').slice(0,31));return result('Device blocked');}
  if(path==='/blocked-devices/unblock'){await request('DEVICE_UNBLOCK',String(get('id','')));return result('Device unblocked');}
  if(path==='/controllers/rename'){if(!usbBridge.hello.capabilities?.controller_rename)throw new Error('Update firmware to rename controllers');await request('CONTROLLER_RENAME',n('index',-1),get('name',''));return result('Controller renamed');}
  if(path==='/controllers/select'){await request('CONTROLLER_SELECT',n('index',-1));return result('Controller selected');}
  if(path==='/capture/start'){await request('CAPTURE_START',String(get('mode','ONCE')).toUpperCase()==='TESTER'?'TESTER':'ONCE');return result('Capture started');}
  if(path==='/capture/status')return result('OK',{capture:await json('CAPTURE_STATUS')});
  if(path==='/capture/stop'){await request('CAPTURE_STOP');return result('Capture stopped');}
  if(path==='/rumble'){await request('CONTROLLER_RUMBLE',Math.max(0,Math.min(255,n('strength',128))),Math.max(50,Math.min(3000,n('duration',500))));return result('Rumble started');}
  if(path==='/controllers/disconnect'){await request('CONTROLLER_DISCONNECT');return result('Controller disconnect requested');}
  if(path==='/controllers/forget'){await request('CONTROLLER_FORGET',n('index',-1));return result('Controller forgotten');}
  if(path==='/profiles')return result('OK',{profiles:await json('PROFILES')});
  if(path==='/profile')return result('OK',{profile:await json('PROFILE_GET',integer(url.searchParams.get('index')??'0'))});
  if(path==='/adapter/rename'){
    if(!usbBridge.hello.capabilities?.adapter_rename)throw new Error('Adapter naming requires newer BlueBridge firmware');
    const name=String(get('name','')).trim();
    if(new TextEncoder().encode(name).length>31||/[|\r\n]/.test(name))throw new Error('Adapter name must be 31 bytes or fewer and contain no line breaks or |');
    await usbReenumeration(()=>request('ADAPTER_RENAME',name));
    const hello=await json('HELLO');
    const expected=name.replace(/["\\\x00-\x1f]/g,'_');
    if((hello.adapter_custom_name||'')!==expected)throw new Error('Adapter name change could not be verified');
    usbBridge.hello=hello;return result('Adapter name saved');
  }
  if(path==='/pair'){await request(get('start',true)?'PAIR_START':'PAIR_STOP');return result('OK',{status:await usbBridge.status()});}
  if(path==='/forget'){await request('FORGET_ALL');return result('Paired controllers cleared');}
  if(path==='/profiles/create')return result('Profile created',{result:await json('PROFILE_CREATE',profileName(get('name','')))});
  if(path==='/profiles/duplicate')return result('Profile duplicated',{result:await json('PROFILE_DUPLICATE',n('index',-1),profileName(get('name','Copy')))});
  if(path==='/profiles/select'){await usbReenumeration(()=>request('PROFILE_SELECT',n('index',-1)));return result('Profile activated');}
  if(path==='/profiles/delete'){await request('PROFILE_DELETE',n('index',-1));return result('Profile deleted');}
  if(path==='/profiles/rename'){await request('PROFILE_RENAME',n('index',-1),profileName(get('name','')));return result('Profile renamed');}
  if(path==='/profile/map'){await request('PROFILE_MAP',n('profile',-1),n('input',-1),n('output',-1));return result('Mapping updated');}
  if(path==='/profile/tuning'){
    if(!BlueBridgeAdapter.supports(usbBridge.hello,'profile_tuning'))throw new Error('Profile tuning is not supported by this firmware');
    const i=n('profile',-1);
    await request('PROFILE_TUNE',i,b('invert_x'),b('invert_y'),b('invert_rx'),b('invert_ry'),n('deadzone_left',8),n('deadzone_right',8),n('trigger_deadzone',4),n('turbo_rate_hz',12),n('turbo_mask',0));
    if(!usbBridge.lastStatus?.multi_controller&&BlueBridgeAdapter.supports(usbBridge.hello,'turbo')){
      await request('PROFILE_TURBO_MODIFIER',i,n('turbo_modifier',8));
      await request('PROFILE_TURBO_CONTROL',i,b('turbo_enabled'),n('turbo_control_mode',0),n('turbo_control_button',13));
    }return result('Profile tuning updated');
  }
  if(path==='/profile/macro'){if(!BlueBridgeAdapter.supports(usbBridge.hello,'macros'))throw new Error('Macros are not supported by this firmware');await request('PROFILE_MACRO',n('profile',-1),n('macro',-1),b('enabled'),String(get('name','')).replace(/[|\r\n]/g,' ').slice(0,15),n('output_mask',0));return result('Macro updated');}
  if(path==='/profile/mister-mapping'){
    const mode=String(get('mode','separate')).toLowerCase().trim();
    if(mode==='separate')await usbReenumeration(()=>request('PROFILE_MAPPING_SEPARATE',n('profile',-1)));
    else if(mode==='share')await usbReenumeration(()=>request('PROFILE_MAPPING_SHARE',n('profile',-1),n('target',-1)));
    else throw new Error('Invalid MiSTer mapping mode');return result('MiSTer mapping updated');
  }
  if(path==='/profile/identity'){if(get('unique',true))await usbReenumeration(()=>request('PROFILE_MAPPING_SEPARATE',n('profile',-1)));else await usbReenumeration(()=>request('PROFILE_MAPPING_SHARE',n('profile',-1),0));return result('MiSTer mapping updated');}
  if(path==='/output'){
    if(method==='POST'){
      const mode=payload.mode;
      usbBridge.hello=await json('HELLO');
      validateUSBOutputMode(mode);
      if(mode===5||mode===7){
        // These identities can hide CDC on Windows. Do not prompt for a serial
        // reconnection that the newly selected USB mode cannot provide.
        const previous=usbBridge.manualDisconnect;
        usbBridge.manualDisconnect=true;
        try{await request('OUTPUT_SET',mode);}
        catch(error){usbBridge.manualDisconnect=previous;throw error;}
        return result('OK',{output:{mode,name:outputNames[mode]}});
      }
      usbBridge.manualDisconnect=false;
      await usbReenumeration(()=>request('OUTPUT_SET',mode));
    }else if(method!=='GET')throw new Error('GET or POST required');
    return result('OK',{output:await json('OUTPUT_GET')});
  }
  if(path==='/config/export')return new Response(JSON.stringify(await usbBridge.exportConfig(),null,2),{headers:{'Content-Type':'application/json'}});
  if(path==='/config/import'){await usbReenumeration(()=>usbBridge.importConfig(payload));return result('Configuration imported');}
  if(path==='/config/reset'){await resetAdapterConfiguration();return result('Configuration reset');}
  throw new Error('Unsupported BlueBridge request');
}
window.fetch=(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  if(url.origin!==location.origin||!url.pathname.startsWith('/api/bluebridge/'))return originalFetch(input,options);
  return usbBridge.exclusive(async()=>{
    try {const data=await dispatchBlueBridge(url,options);return data instanceof Response?data:new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});}
    catch(error){return new Response(JSON.stringify({ok:false,type:'error',message:error.message}),{status:400,headers:{'Content-Type':'application/json'}});}
  });
};
async function resetAdapterConfiguration() {
  await usbBridge.request('FORGET_ALL',[],4000);
  try {await usbReenumeration(()=>usbBridge.request('CONFIG_RESET',[],2000));}catch(error){if(usbBridge.port)throw error;}
  if(!usbBridge.port)await reconnectAdapter();
  await usbBridge.request('PAIR_STOP',[],2000);
  const controllers=await usbBridge.json('CONTROLLERS');if((controllers.controllers||[]).length)throw new Error('Configuration reset could not be verified');
}
function browserStep(title,message,label,action) {
  return new Promise((resolve,reject)=>{
    const modal=document.getElementById('usbStepModal');modal.classList.add('show');
    document.getElementById('usbStepTitle').textContent=title;document.getElementById('usbStepMessage').textContent=message;
    const button=document.getElementById('usbStepContinue'),cancel=document.getElementById('usbStepCancel');button.textContent=label;button.disabled=false;
    const close=()=>{modal.classList.remove('show');button.onclick=null;cancel.onclick=null;};
    button.onclick=async()=>{button.disabled=true;try{const value=await action();close();resolve(value);}catch(error){document.getElementById('usbStepMessage').textContent=error.message;button.disabled=false;}};
    cancel.onclick=()=>{close();reject(new Error('USB access was cancelled. Reconnect your adapter to continue.'));};
  });
}
async function usbReenumeration(work) {
  usbBridge.reenumerating=true;
  try {
    const result=await work();await delay(400);
    try{await usbBridge.json('HELLO');}catch(_){await usbBridge.close();await reconnectAdapter(2500);}
    return result;
  } finally {usbBridge.reenumerating=false;document.dispatchEvent(new Event('bluebridge-usb-change'));}
}
async function reconnectAdapter(timeout=12000) {
  const end=Date.now()+timeout,expectedId=usbBridge.adapterId;
  if(usbBridge.lastDevice&&!usbBridge.lastPort){
    while(Date.now()<end){
      if(usbBridge.manualDisconnect)throw new Error('Bluetooth reconnect cancelled');
      if(usbBridge.port)return;
      try{await usbBridge.openBLE(usbBridge.lastDevice,expectedId);return;}catch(_) {}
      await delay(500);
    }
    await browserStep('Reconnect MC BlueBridge','Make sure no controller is connected, then select the same MC BlueBridge adapter to continue.','Connect adapter',async()=>usbBridge.openBLE(await chooseBlueBridgeDevice(),expectedId));
    return;
  }
  while(Date.now()<end){
    if(usbBridge.manualDisconnect)throw new Error('USB reconnect cancelled');
    if(usbBridge.port)return;
    const candidates=usbBridge.lastPort?[usbBridge.lastPort]:[];
    if(expectedId){for(const port of await navigator.serial.getPorts()){if(isBlueBridgePort(port)&&!candidates.includes(port))candidates.push(port);}}
    for(const port of candidates){try{await usbBridge.open(port,expectedId);return;}catch(_) {}}
    await delay(350);
  }
  await browserStep('Reconnect MC BlueBridge','Select the same MC BlueBridge adapter to continue.','Connect adapter',async()=>usbBridge.open(await chooseBlueBridgePort(),expectedId));
}
