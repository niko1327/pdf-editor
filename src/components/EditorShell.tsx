import { Toolbar } from './Toolbar';
import { PageThumbnails } from './PageThumbnails';
import { PageViewer } from './PageViewer';
import { PropertiesPanel } from './PropertiesPanel';
import { MergeDropZone } from './MergeDropZone';
import { ShortcutsDialog } from './ShortcutsDialog';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useUnsavedChangesWarning } from '../hooks/useUnsavedChangesWarning';
import './EditorShell.css';

export function EditorShell() {
  useKeyboardShortcuts();
  useUnsavedChangesWarning();
  return (
    <div className="editor-shell">
      <Toolbar />
      <div className="editor-shell__body">
        <PageThumbnails />
        <PageViewer />
        <PropertiesPanel />
      </div>
      <MergeDropZone />
      <ShortcutsDialog />
    </div>
  );
}
