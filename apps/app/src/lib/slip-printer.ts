import { PermissionsAndroid, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";

export interface PairedDevice {
  address: string;
  name: string;
  isPrinter: boolean;
}

interface SlipPrinterModule {
  pairedDevices(): Promise<PairedDevice[]>;
  print(address: string, files: string[]): Promise<void>;
}

const LAST_PRINTER = "@pw:slip-printer";
/** From Android 12 on, an app must ask before it talks to a paired device. */
const FIRST_ANDROID_THAT_ASKS = 31;

// Missing in the browser, on iPhone and in app versions made before this feature.
const printer = requireOptionalNativeModule<SlipPrinterModule>("SlipPrinter");
export const canPrintSlips = printer !== null;

async function askPermission(): Promise<void> {
  if (Platform.OS !== "android" || Number(Platform.Version) < FIRST_ANDROID_THAT_ASKS) return;
  const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  if (answer !== PermissionsAndroid.RESULTS.GRANTED) throw Object.assign(new Error("not allowed"), { code: "NO_PERMISSION" });
}

/** Paired devices: the last used printer first, then other printers, then the rest (many printers do not say what they are). */
export async function pairedDevices(): Promise<PairedDevice[]> {
  if (!printer) return [];
  await askPermission();
  const [devices, last] = await Promise.all([printer.pairedDevices(), AsyncStorage.getItem(LAST_PRINTER)]);
  const rank = (d: PairedDevice) => (d.address === last ? 0 : d.isPrinter ? 1 : 2);
  return [...devices].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export async function printSlips(address: string, files: string[]): Promise<void> {
  if (!printer) throw new Error("This phone cannot print.");
  await printer.print(address, files);
  await AsyncStorage.setItem(LAST_PRINTER, address).catch(() => undefined);
}

export function printProblem(error: unknown, isTelugu: boolean): string {
  const say = (te: string, en: string) => (isTelugu ? te : en);
  switch ((error as { code?: string }).code) {
    case "BLUETOOTH_OFF":
      return say("ఫోన్‌లో బ్లూటూత్ ఆన్ చేయండి.", "Switch on Bluetooth on this phone.");
    case "NO_PERMISSION":
      return say("ఫోన్ సెట్టింగ్స్‌లో ఈ యాప్‌కు Nearby devices అనుమతి ఇవ్వండి.", "Allow Nearby devices for this app in the phone's settings.");
    case "PRINTER_UNREACHABLE":
      return say("ప్రింటర్ స్పందించలేదు. అది ఆన్‌లో, దగ్గరలో ఉందో చూడండి.", "The printer did not answer. Check that it is on and near you.");
    default:
      return say("స్లిప్ ప్రింట్ కాలేదు. మళ్లీ ప్రయత్నించండి.", "The slip was not printed. Try again.");
  }
}
