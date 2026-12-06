const storageKey = 'dulceflow:cake-preview-login';

interface PreviewLoginDraft {
  path: string;
  variantId: number;
  selections: Array<{ optionId: number; quantity: number }>;
  quantity: number;
  requestedServings?: number;
  editItemId?: string;
  expiresAt: number;
}

export const saveCakePreviewLoginDraft = (draft: Omit<PreviewLoginDraft, 'expiresAt'>) =>
  sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, expiresAt: Date.now() + 30 * 60_000 }));

export const readCakePreviewLoginDraft = (path: string): PreviewLoginDraft | null => {
  try {
    const draft = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as PreviewLoginDraft | null;
    return draft && draft.path === path && draft.expiresAt > Date.now() && Array.isArray(draft.selections) ? draft : null;
  } catch {
    return null;
  }
};

export const clearCakePreviewLoginDraft = () => sessionStorage.removeItem(storageKey);
