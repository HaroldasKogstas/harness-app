import { stripVTControlCharacters } from 'node:util';

export const withoutCodes = (text: string): string => (text.includes('\x1b') ? stripVTControlCharacters(text) : text);
