import { useEffect } from 'react';
import { useDocStore } from '../store/documentStore';

/** Makes the browser ask "Leave site?" before closing or reloading the tab with unexported edits. */
export function useUnsavedChangesWarning() {
  const isDirty = useDocStore((s) => s.isDirty);
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);
}
