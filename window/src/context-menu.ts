import type { ContextMenuParams, MenuItemConstructorOptions } from 'electron';

type Flags = Pick<ContextMenuParams['editFlags'], 'canUndo' | 'canRedo' | 'canCut' | 'canCopy' | 'canPaste' | 'canSelectAll'>;

export type MenuParams = Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'linkURL' | 'mediaType' | 'misspelledWord' | 'dictionarySuggestions'> & { editFlags: Flags };

export type MenuActions = {
  copy(selection: string): void;
  cut(selection: string): void;
  copyText(text: string): void;
  openLink(url: string): void;
  copyImage(): void;
  saveImage(): void;
  replace(word: string): void;
  learn(word: string): void;
};

export function contextMenuItems(params: MenuParams, act: MenuActions): MenuItemConstructorOptions[] {
  const groups: MenuItemConstructorOptions[][] = [];
  const flags = params.editFlags;
  if (params.isEditable) {
    if (params.misspelledWord !== '') groups.push([...params.dictionarySuggestions.map((word) => ({ label: word, click: () => act.replace(word) })), { label: 'Add to dictionary', click: () => act.learn(params.misspelledWord) }]);
    groups.push(
      [
        { role: 'undo', enabled: flags.canUndo },
        { role: 'redo', enabled: flags.canRedo },
      ],
      [
        { label: 'Cut', enabled: flags.canCut, click: () => act.cut(params.selectionText) },
        { label: 'Copy', enabled: flags.canCopy, click: () => act.copy(params.selectionText) },
        { role: 'paste', enabled: flags.canPaste },
      ],
      [{ role: 'selectAll', enabled: flags.canSelectAll }],
    );
  } else if (params.selectionText.trim() !== '') groups.push([{ label: 'Copy', click: () => act.copy(params.selectionText) }]);
  if (/^https?:\/\//i.test(params.linkURL)) {
    groups.push([
      { label: 'Open link', click: () => act.openLink(params.linkURL) },
      { label: 'Copy link address', click: () => act.copyText(params.linkURL) },
    ]);
  }
  if (params.mediaType === 'image') {
    groups.push([
      { label: 'Copy image', click: () => act.copyImage() },
      { label: 'Save image as…', click: () => act.saveImage() },
    ]);
  }
  return groups.flatMap((group, index) => (index === 0 ? group : [{ type: 'separator' as const }, ...group]));
}
