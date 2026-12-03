/** Text boxes placed with the Add text tool open straight into typing. */
const pendingEdit = new Set<string>();
export const requestTextEdit = (id: string) => void pendingEdit.add(id);
export const takeTextEditRequest = (id: string) => pendingEdit.delete(id);
