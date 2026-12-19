'use strict';
// Identity is independent of firmware version: Full and Lite share a base version.
const BlueBridgeAdapter = (() => {
  const liteExcluded = new Set(['multi_controller_mode', 'multi_controller_diagnostics',
    'controller_output_override', 'native_xinput_modes', 'turbo', 'macros', 'profile_tuning', 'output_selection']);
  function identity(device = {}) {
    const fields = String(device.firmware_id || '').split('|');
    if (Number(device.protocol) !== 2 || !fields[1]) return null;
    if (device.hardware === 'Pico W' && fields[0] === 'MCBLUEBRIDGE_LITE' && fields[2] === 'PICOW' &&
        (!device.edition || device.edition === 'lite'))
      return {edition:'lite', hardware:'Pico W', product:'MC BlueBridge Lite', label:'Pico W (Lite)'};
    if (device.hardware === 'Pico 2 W' && fields[0] === 'MCBLUEBRIDGE' && fields[2] === 'PICO2W' &&
        (!device.edition || device.edition === 'full'))
      return {edition:'full', hardware:'Pico 2 W', product:'MC BlueBridge', label:'Pico 2 W (Full)'};
    return null;
  }
  function isLite(device) { return identity(device)?.edition === 'lite'; }
  function supports(device = {}, feature) {
    if (isLite(device) && liteExcluded.has(feature)) return false;
    const caps = device.capabilities || {};
    if (Object.prototype.hasOwnProperty.call(caps, feature)) return caps[feature] === true;
    // Older Full firmware predates capability flags for these existing features.
    if (['turbo', 'macros', 'profile_tuning', 'output_selection'].includes(feature))
      return identity(device)?.edition === 'full';
    return false;
  }
  return Object.freeze({identity, isLite, supports});
})();
