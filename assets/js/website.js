'use strict';
function renderUSBConnection() {
  const connected=Boolean(usbBridge.port),button=document.getElementById('usbConnectBtn');
  button.textContent=connected?'Disconnect USB':'Connect via USB';
  button.disabled=usbBridge.reenumerating;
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
if(!usbSupported){document.getElementById('usbConnectBtn').disabled=true;document.getElementById('usbCompatibility').textContent=window.isSecureContext?'This browser cannot connect to USB serial adapters. Open this website in desktop Chrome or Edge.':'USB configuration requires a secure connection. Open this website over HTTPS.';}
document.getElementById('usbConnectBtn').onclick=async()=>{
  const button=document.getElementById('usbConnectBtn');button.disabled=true;usbError('');
  try {
    if(usbBridge.port){usbBridge.manualDisconnect=true;await usbBridge.exclusive(async()=>{try{await usbBridge.request('CAPTURE_STOP');}catch(_){}await usbBridge.close();});}
    else {
      const port=await chooseBlueBridgePort();
      usbBridge.manualDisconnect=false;
      await usbBridge.exclusive(()=>usbBridge.open(port));await refresh();
    }
  }catch(error){if(error.name!=='NotFoundError')usbError(error.message);}
  finally{renderUSBConnection();if(!usbSupported)button.disabled=true;}
};
document.addEventListener('bluebridge-usb-change',renderUSBConnection);
if(navigator.serial)navigator.serial.addEventListener('disconnect',async event=>{if(event.target!==usbBridge.port)return;const expected=usbBridge.reenumerating;if(!expected&&!usbBridge.manualDisconnect)usbBridge.reenumerating=true;await usbBridge.close();if(!expected&&!usbBridge.manualDisconnect)usbBridge.recoverConnection().catch(error=>usbError(error.message));});
for(const element of document.querySelectorAll('.stat[role="button"]'))element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();element.click();}});
window.addEventListener('pagehide',()=>{if(usbBridge.port){usbBridge.request('CAPTURE_STOP').catch(()=>{});}});
renderUSBConnection();
