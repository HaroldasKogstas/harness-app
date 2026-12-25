export type PickFrom = 'camera' | 'photos' | 'files';

export function pickLocalFiles(from: PickFrom = 'files'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = from !== 'camera';
    if (from !== 'files') input.accept = from === 'camera' ? 'image/*' : 'image/*,video/*';
    if (from === 'camera') input.capture = 'environment';
    input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}
