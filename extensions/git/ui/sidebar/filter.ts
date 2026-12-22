export const filterMemory = new Map<string, string>();

export const forgetFilter = (repo: string): void => void filterMemory.delete(repo);
