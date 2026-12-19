const usbDiagnosticStores=new Map();
let usbDiagnosticBusy=false;
function usbDiagnosticStore(id=usbBridge.adapterId){
  if(!id)throw new Error('Connect an MC BlueBridge adapter first');
  if(!usbDiagnosticStores.has(id))usbDiagnosticStores.set(id,{adapter_id:id,capturing:false,started:null,sequence:0,events:[],connections:{},failures:{},current:null,last_failure:null,error:''});
  return usbDiagnosticStores.get(id);
}
function recordUSBDiagnostic(id,kind,value){
  const store=usbDiagnosticStores.get(id);if(!store?.capturing)return;
  store.events.push({sequence:++store.sequence,time:new Date().toISOString(),adapter:id,kind,value});
  if(store.events.length>1500)store.events.splice(0,store.events.length-1500);
}
function snapshotUSBDiagnostic(store,value,selected=false){
  const key=String(value.slot||0);
  if(JSON.stringify(store.connections[key])!==JSON.stringify(value))recordUSBDiagnostic(store.adapter_id,'bluetooth',value);
  store.connections[key]=value;if(selected)store.current=value;
  if((value.failed_stage&&!['none',''].includes(value.failed_stage))||Number(value.status)>0){store.failures[key]=value;store.last_failure=value;}
}
function usbDiagnosticSummary(store){return {capturing:store.capturing,started:store.started,event_count:store.events.length,connections:Object.values(store.connections),last_failure:store.last_failure,error:store.error};}
async function sampleUSBDiagnostics(store){
  if(!usbBridge.port||usbBridge.adapterId!==store.adapter_id)throw new Error('Captured adapter is disconnected');
  const hello=await usbBridge.json('HELLO');
  const mode=hello.capabilities?.multi_controller_mode?await usbBridge.json('MODE_GET'):{multi_controller:false,max_connected:1};
  const current=await usbBridge.json('BT_DIAGNOSTICS');snapshotUSBDiagnostic(store,current,true);
  let connections=[current];const all=!mode.multi_controller||!!hello.capabilities?.multi_controller_diagnostics;
  if(mode.multi_controller&&all){connections=[];for(let slot=0;slot<Math.max(1,Math.min(Number(mode.max_connected)||2,4));slot++){const value=await usbBridge.json('BT_DIAGNOSTICS',[slot]);snapshotUSBDiagnostic(store,value);connections.push(value);}}
  return {mode,connections,all_connections_available:all};
}
async function dispatchUSBDiagnostics(path,method){
  const post=path.endsWith('/start')||path.endsWith('/stop');if(method!==(post?'POST':'GET'))throw new Error((post?'POST':'GET')+' required');
  const store=usbDiagnosticStore();
  if(path==='/diagnostics/start'){
    if(!usbBridge.port)throw new Error('Connect the adapter before starting capture');
    if(!store.capturing){Object.assign(store,{capturing:true,started:new Date().toISOString(),sequence:0,events:[],connections:{},failures:{},current:null,last_failure:null,error:''});}
  }else if(path==='/diagnostics/stop'){store.capturing=false;}
  else if(path==='/diagnostics/report'){
    const extra={};
    if(usbBridge.port){
      for(const [key,work] of [['adapter_status',()=>usbBridge.status()],['connection_capture',()=>sampleUSBDiagnostics(store)],['controllers',()=>usbBridge.json('CONTROLLERS')],['blocked_devices',()=>usbBridge.json('BLOCKED_DEVICES')]]){try{extra[key]=await work();}catch(e){extra[key+'_error']=e.message;}}
      if(extra.adapter_status?.controller_connected){try{
        const hid=await usbBridge.json('HID_DIAGNOSTICS',[0]),total=Number(hid.descriptor_length||0);
        if(!Number.isInteger(total)||total<0||total>8192)throw new Error('Invalid HID descriptor length');
        const parts=[hid.descriptor_hex||''];
        for(let offset=128;offset<total;offset+=128){const part=await usbBridge.json('HID_DIAGNOSTICS',[offset]);if(Number(part.offset)!==offset||Number(part.descriptor_length)!==total)throw new Error('HID descriptor changed while reading');parts.push(part.descriptor_hex||'');}
        hid.full_descriptor_hex=parts.join('');if(hid.full_descriptor_hex.length!==total*2||!/^[0-9a-f]*$/i.test(hid.full_descriptor_hex))throw new Error('Incomplete HID descriptor');extra.hid=hid;
      }catch(e){extra.hid_error=e.message;}}
    }else extra.adapter_status={detected:false,message:'Adapter disconnected; saved capture retained'};
    return {ok:true,report:{app:'MC BlueBridge Website 1.0.2',host:navigator.userAgent,adapter_id:store.adapter_id,capturing:store.capturing,started:store.started,events:store.events.slice(),connections:Object.values(store.connections),connection_failures:Object.values(store.failures),current:store.current,last_failure:store.last_failure,diagnostic_error:store.error,...extra}};
  }else if(path!=='/diagnostics')throw new Error('Unknown diagnostic action');
  return {ok:true,diagnostics:usbDiagnosticSummary(store)};
}
setInterval(()=>{
  const store=usbDiagnosticStores.get(usbBridge.adapterId);if(!store?.capturing||usbDiagnosticBusy||usbBridge.reenumerating)return;
  if(!usbBridge.port){store.error='Adapter disconnected; capture retained';return;}
  usbDiagnosticBusy=true;
  usbBridge.exclusive(async()=>{try{await sampleUSBDiagnostics(store);store.error='';}catch(e){store.error=e.message;recordUSBDiagnostic(store.adapter_id,'diagnostic_error',e.message);}}).finally(()=>{usbDiagnosticBusy=false;});
},2000);
