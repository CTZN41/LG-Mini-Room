// Physical IDs identify ThinQ units, including multiple units of the same model.
export const cameraUnitId = modelCode => 'camera-unit:' + modelCode;
export function uniqueDevices(devices) {
  const byId = new Map();
  for (const device of devices) if (device.id) byId.set(device.id, device);
  return [...byId.values()];
}
