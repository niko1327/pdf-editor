import { Toolbar } from './Toolbar';
import { PageThumbnails } from './PageThumbnails';
import { PageViewer } from './PageViewer';
import { PropertiesPanel } from './PropertiesPanel';
import { MergeDropZone } from './MergeDropZone';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import './EditorShell.css';

export function EditorShell() {
  useKeyboardShortcuts();
  return (
    <div className="editor-shell">
      <Toolbar />
      <div className="editor-shell__body">
        <PageThumbnails />
        <PageViewer />
        <PropertiesPanel />
      </div>
      <MergeDropZone />
    </div>
  );
}
