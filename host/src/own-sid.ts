import type { Ffi } from '@harness/protocol/jobs';

const thisProcess = 0xffffffffffffffffn;
const tokenQuery = 0x8;
const tokenUser = 1;
const sidAt = 16;

export function ownSid(): string | undefined {
  try {
    const { DynamicLibrary } = process.getBuiltinModule('node:ffi') as Ffi;
    const security = new DynamicLibrary('advapi32.dll');
    const openToken = security.getFunction('OpenProcessToken', { arguments: ['pointer', 'uint32', 'buffer'], return: 'int32' });
    const tokenFacts = security.getFunction('GetTokenInformation', { arguments: ['pointer', 'int32', 'buffer', 'uint32', 'buffer'], return: 'int32' });
    const opened = Buffer.alloc(8);
    const user = Buffer.alloc(256);
    if (openToken(thisProcess, tokenQuery, opened) === 0) return undefined;
    const token = opened.readBigUInt64LE();
    const read = tokenFacts(token, tokenUser, user, user.length, Buffer.alloc(4));
    new DynamicLibrary('kernel32.dll').getFunction('CloseHandle', { arguments: ['pointer'], return: 'int32' })(token);
    if (read === 0) return undefined;
    const sid = user.subarray(sidAt);
    const parts = Array.from({ length: sid.readUInt8(1) }, (_, index) => sid.readUInt32LE(8 + index * 4));
    return `S-${sid.readUInt8(0)}-${sid.readUIntBE(2, 6)}-${parts.join('-')}`;
  } catch {
    return undefined;
  }
}
