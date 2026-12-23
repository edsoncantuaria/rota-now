import { useEffect, useState } from 'react';
import { browserUsb, knownPrinter, requestPrinter, type UsbDevice } from './usb';

/** The USB printer of this computer, following it as it is plugged in and out. */
export function useUsbPrinter() {
  const [usb] = useState(browserUsb);
  const [device, setDevice] = useState<UsbDevice | null>(null);

  useEffect(() => {
    if (!usb) return;
    let alive = true;
    const look = () =>
      void knownPrinter(usb).then(
        (found) => alive && setDevice(found),
        () => alive && setDevice(null),
      );
    look();
    usb.addEventListener('connect', look);
    usb.addEventListener('disconnect', look);
    return () => {
      alive = false;
      usb.removeEventListener('connect', look);
      usb.removeEventListener('disconnect', look);
    };
  }, [usb]);

  /** Leaves the current printer when the chooser is closed without picking one. */
  const find = async () => {
    const found = usb ? await requestPrinter(usb) : null;
    if (found) setDevice(found);
  };

  return { supported: !!usb, device, find };
}
