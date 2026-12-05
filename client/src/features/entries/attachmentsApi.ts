import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DocumentFile, EntryAttachments, EntryKind } from '../../../../shared/types';
import { apiFetch } from '../../lib/apiFetch';
import { ENTRY_API } from '../../lib/routes';

/**
 * Files uploaded into an entry (they live in its own folder in Documents). The key starts with
 * 'documents', so any change in Documents (here or on another device) refreshes it too.
 */
export const attachmentsKey = (kind: EntryKind, id: string | null) =>
  ['documents', 'attachments', kind, id ?? 'new'] as const;

export function useAttachments(kind: EntryKind, id: string | null) {
  return useQuery({
    queryKey: attachmentsKey(kind, id),
    queryFn: () => apiFetch<EntryAttachments>(`${ENTRY_API[kind]}/${id}/attachments`),
    enabled: !!id,
  });
}

export async function uploadAttachment(
  kind: EntryKind,
  id: string,
  file: File,
): Promise<DocumentFile> {
  const form = new FormData();
  form.set('file', file, file.name);
  return (
    await apiFetch<{ document: DocumentFile }>(`${ENTRY_API[kind]}/${id}/attachments`, {
      method: 'POST',
      body: form,
    })
  ).document;
}

/** Everything that shows files: the entry's own list, Documents, links, Home. */
export function useRefreshAfterAttach() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['documents'] });
    void qc.invalidateQueries({ queryKey: ['links'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
  };
}

export function useDeleteAttachment(kind: EntryKind, id: string | null) {
  const qc = useQueryClient();
  const refresh = useRefreshAfterAttach();
  return useMutation({
    mutationFn: (fileId: string) =>
      apiFetch(`${ENTRY_API[kind]}/${id}/attachments/${fileId}`, { method: 'DELETE' }),
    onMutate: (fileId) => {
      // Gone from the entry at once.
      qc.setQueryData<EntryAttachments>(attachmentsKey(kind, id), (a) =>
        a ? { ...a, items: a.items.filter((f) => f.id !== fileId) } : a,
      );
      qc.removeQueries({ queryKey: ['document', fileId] });
    },
    onSettled: refresh,
  });
}
