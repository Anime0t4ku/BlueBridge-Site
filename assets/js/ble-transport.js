'use strict';
// Bluetooth LE link: the same BB1 line protocol as USB, carried by a GATT service.
// BlueBridge advertises it only while no controller is connected and pairing is off,
// and closes the link as soon as a controller connects.
const blueBridgeBLE={service:'7b1e0001-4f5c-4b8e-9d2a-8c3e5b6a1f00',rx:'7b1e0002-4f5c-4b8e-9d2a-8c3e5b6a1f00',tx:'7b1e0003-4f5c-4b8e-9d2a-8c3e5b6a1f00'};
const bleSupported=Boolean(navigator.bluetooth&&window.isSecureContext);
function chooseBlueBridgeDevice(){return navigator.bluetooth.requestDevice({filters:[{services:[blueBridgeBLE.service]}]});}

class BlueBridgeBLELink {
  constructor(device) {
    this.device=device; this.rx=null; this.tx=null; this.onData=null; this.onClose=null; this.closed=false;
    this.notified=event=>{const v=event.target.value;this.onData?.(new Uint8Array(v.buffer,v.byteOffset,v.byteLength));};
    this.disconnected=()=>this.finish();
  }
  async open() {
    this.device.addEventListener('gattserverdisconnected',this.disconnected);
    try {
      const service=await (await this.device.gatt.connect()).getPrimaryService(blueBridgeBLE.service);
      this.rx=await service.getCharacteristic(blueBridgeBLE.rx); this.tx=await service.getCharacteristic(blueBridgeBLE.tx);
      this.tx.addEventListener('characteristicvaluechanged',this.notified); await this.tx.startNotifications();
    } catch (error) { await this.close(); throw error; }
  }
  // The adapter accepts writes of up to 512 bytes; lines end with '\n' and may span writes.
  async write(bytes) { for (let offset=0;offset<bytes.length;offset+=500) await this.rx.writeValueWithResponse(bytes.slice(offset,offset+500)); }
  finish() {
    if (this.closed) return; this.closed=true;
    this.device.removeEventListener('gattserverdisconnected',this.disconnected);
    this.tx?.removeEventListener('characteristicvaluechanged',this.notified);
    this.onClose?.();
  }
  async close() { const gatt=this.device.gatt; this.onClose=null; this.finish(); if (gatt.connected) gatt.disconnect(); }
}
