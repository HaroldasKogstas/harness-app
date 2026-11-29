import fs from 'node:fs';
import path from 'node:path';
import * as ResEdit from 'resedit';
import { appIconFile, appIcons, icoSizes } from '@harness/protocol/app-icons';
import { icoFile, iconPixels } from '../window/src/tray-icon.ts';

const iconSizes = [16, 24, 32, 48, 64, 256];

export function harnessIco(): Buffer {
  return icoFile(iconPixels, iconSizes);
}

export function writeAppIcons(folder: string): void {
  fs.mkdirSync(folder, { recursive: true });
  for (const icon of appIcons) fs.writeFileSync(path.join(folder, appIconFile(icon)), icoFile((size) => iconPixels(size, icon), icoSizes));
}

export const harnessInfo = { FileDescription: 'Harness', ProductName: 'Harness', InternalName: 'Harness', OriginalFilename: 'Harness.exe', CompanyName: '' };

export function stampHarnessExe(exe: string, ico: Buffer): void {
  const image = ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const resources = ResEdit.NtExecutableResource.from(image);
  const [group] = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group?.id ?? 1, group?.lang ?? 1033, ResEdit.Data.IconFile.from(ico).icons.map((icon) => icon.data));
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(resources.entries);
  if (info === undefined) throw new Error(`${exe} has no version info.`);
  for (const language of info.getAllLanguagesForStringValues()) {
    info.setStringValues(language, harnessInfo);
  }
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(image);
  fs.writeFileSync(exe, Buffer.from(image.generate()));
}
