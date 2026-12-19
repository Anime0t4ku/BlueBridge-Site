'use strict';
function renderUSBConnection() {
  const connected=Boolean(usbBridge.port),ble=usbBridge.transport==='ble',button=document.getElementById('usbConnectBtn'),bleButton=document.getElementById('bleConnectBtn');
  button.textContent=connected&&!ble?'Disconnect USB':'Connect via USB';
  button.disabled=usbBridge.reenumerating||!usbSupported;button.classList.toggle('hidden',connected&&ble);
  bleButton.textContent=connected&&ble?'Disconnect Bluetooth':'Connect via Bluetooth';
  bleButton.disabled=usbBridge.reenumerating||!bleSupported;bleButton.classList.toggle('hidden',connected&&!ble);
  if(usbBridge.reenumerating){const badge=document.getElementById('connection');badge.classList.remove('ok');badge.querySelector('span').textContent='Reconnecting USB…';}
  if(!usbBridge.reenumerating)document.getElementById('usbEmpty').classList.toggle('hidden',connected);
  if(!usbBridge.reenumerating)document.getElementById('adapterWorkspace').classList.toggle('hidden',!connected);
  if(!connected&&!usbBridge.reenumerating){
    setConnection(false);statusData={};controllersData={controllers:[]};profilesData=null;profileData=null;currentController=-1;currentProfile=-1;offlineManagement=false;editorDirty=false;
    if(testerTimer){clearInterval(testerTimer);testerTimer=null;}
    captureRun++;document.getElementById('captureModal').classList.remove('show');showPage('overview');
  }
}
function usbError(message) {
  const box=document.getElementById('usbError');box.textContent=message;box.classList.toggle('hidden',!message);
}
const usbSupported=Boolean(navigator.serial&&window.isSecureContext);
if(!usbSupported)document.getElementById('usbCompatibility').textContent=!window.isSecureContext?'Configuration requires a secure connection. Open this website over HTTPS.':bleSupported?'USB configuration needs desktop Chrome or Edge. On this device, connect over Bluetooth.':'This browser cannot connect to USB serial adapters or Bluetooth devices. Open this website in desktop Chrome or Edge.';
else if(!bleSupported)document.getElementById('bleCompatibility').textContent='This browser cannot connect over Bluetooth.';
async function connectAdapter(choose,open) {
  for(const id of ['usbConnectBtn','bleConnectBtn'])document.getElementById(id).disabled=true;usbError('');
  try {
    if(usbBridge.port){usbBridge.manualDisconnect=true;await usbBridge.exclusive(async()=>{try{await usbBridge.request('CAPTURE_STOP');}catch(_){}await usbBridge.close();});}
    else {
      const target=await choose();
      usbBridge.manualDisconnect=false;
      await usbBridge.exclusive(()=>open(target));await refresh();
    }
  }catch(error){if(error.name!=='NotFoundError')usbError(error.message);}
  finally{renderUSBConnection();}
}
document.getElementById('usbConnectBtn').onclick=()=>connectAdapter(chooseBlueBridgePort,port=>usbBridge.open(port));
document.getElementById('bleConnectBtn').onclick=()=>connectAdapter(chooseBlueBridgeDevice,device=>usbBridge.openBLE(device));
document.addEventListener('bluebridge-usb-change',renderUSBConnection);
if(navigator.serial)navigator.serial.addEventListener('disconnect',async event=>{if(event.target!==usbBridge.port)return;const expected=usbBridge.reenumerating;if(!expected&&!usbBridge.manualDisconnect)usbBridge.reenumerating=true;await usbBridge.close();if(!expected&&!usbBridge.manualDisconnect)usbBridge.recoverConnection().catch(error=>usbError(error.message));});
for(const element of document.querySelectorAll('.stat[role="button"]'))element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();element.click();}});
window.addEventListener('pagehide',()=>{if(usbBridge.port){usbBridge.request('CAPTURE_STOP').catch(()=>{});}});
renderUSBConnection();
